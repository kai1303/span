"""Exercise the installed SSH entry point with a disposable repo and App Server fixture."""
import json
import os
from pathlib import Path
import shutil
import select
import signal
import struct
import subprocess as sp
import sys
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
BINARY = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'backend/target/debug/workspace-api'


def send(p, value):
    data = value if isinstance(value, bytes) else json.dumps(value).encode()
    p.stdin.write(struct.pack('>Q', len(data)) + data)
    p.stdin.flush()


def read(p, raw=False):
    header = p.stdout.read(8)
    assert len(header) == 8, ('connection ended', p.poll())
    n, = struct.unpack('>Q', header)
    assert n <= 32 * 1024 * 1024
    data = p.stdout.read(n)
    return data if raw else json.loads(data)


def run(root, stop, browser=False, claude=None):
    key = str(uuid.uuid4())
    job = root / ('session-' + key)
    marker = root / 'started'
    marker.unlink(missing_ok=True)
    ready = root / 'continue'
    ready.unlink(missing_ok=True)

    def connect(op):
        p = sp.Popen(['/bin/sh', ROOT / 'server/factory-worker.sh', 'session'],
                     env=dict(os.environ, HOME=str(root.parents[2]), WORKSPACE_TEST_DB='fixture',
                              SPAN_TEST_CLAUDE=str(root/'fake-claude')),
                     stdin=sp.PIPE, stdout=sp.PIPE, start_new_session=True)
        send(p, [op, key])
        return p

    def disconnect(p):
        os.killpg(p.pid, signal.SIGKILL)
        p.wait()

    repo = root / 'fixture'
    def git(*args):
        return sp.check_output(['git', *args], cwd=repo)
    base = git('rev-parse', 'HEAD').decode().strip()
    pack = sp.check_output(['git', 'pack-objects', '--stdout', '--revs'], input=(base+'\n').encode(), cwd=repo)
    ident = str(uuid.uuid4())
    model = dict(model='gpt-6.3-astra' if claude else 'builder', effort='medium' if not claude else 'high')
    row = dict(id=ident, task='sample', title='Change hello', path='', created=int(time.time()*1000),
               stage='coding', check='patch', base=base, tree='', checks='', patch='', summary='',
               events=[], error='', branch='span/'+ident, featureHead=base, workerKey='synthetic',
               continuousImplementation=True, sharedImplementation=True,
               profiles=dict(coding=model, testing=model, review=dict(model='reviewer',effort='high')))
    if not claude:
        row['factoryProfile'] = dict(name='custom',source='task',worker='remote',effort='medium',repairs=2)
    if claude:
        row['profiles']['review'] = dict(provider='claude', model='opus', instructions=claude)
    try:
        p = connect('Launch')
        assert read(p) == {'Ready': 8}
        send(p, dict(Candidate=dict(prompt=dict(phase='coding', scenario='browser' if browser else ('plain' if claude else 'medium')), direct_brief='Change hello')))
        send(p, dict(run=row, reads=[], assessments={}, preview='', steering=False))
        send(p, pack)
        while not marker.exists():
            if not select.select([p.stdout], [], [], 0.25)[0]:
                continue
            e = read(p)
            assert 'Progress' in e, str(e)[-420:]
            time.sleep(.08)
        pid = int(marker.read_text())
        disconnect(p)
        time.sleep(.25)
        os.kill(pid, 0)
        attached = connect('Attach')
        assert read(attached) == {'Ready': 8}
        assert read(attached)['Progress']['run']['id'] == ident
        disconnect(attached)
        if stop:
            assert read(connect('Stop')) == {'Ready': 8}
            for _ in range(50):
                try:
                    os.kill(pid, 0)
                except ProcessLookupError:
                    break
                time.sleep(.1)
            else:
                raise AssertionError('Codex fixture survived Stop')
        else:
            ready.touch()
            time.sleep(2)
            attached = connect('Attach')
            assert read(attached) == {'Ready': 8}
            saved = False
            captured = 0
            while True:
                e = read(attached)
                if 'Video' in e:
                    data = read(attached, raw=True)
                    assert len(data) > 512 and data.startswith(bytes.fromhex('1a45dfa3'))
                    captured += 1
                elif 'Saved' in e:
                    saved = True
                elif 'Done' in e:
                    state, ok, error = e['Done']
                    if claude == 'blocked':
                        result = state['run']
                        assert saved and not ok and error
                        assert result['reviewBlock'] == len(result['turns']) - 1
                        assert result['turns'][-1]['output'] == 'Missing required evidence.'
                        assert not result['turns'][-1].get('checked')
                        break
                    if claude in ('invalid', 'login', 'tool', 'partial'):
                        assert saved and not ok and 'Claude Code' in error, str(e)[-500:]
                        assert 'fixture-private-canary' not in str(e)
                        assert not state['run']['turns'][-1].get('checked')
                        assert state['run']['turns'][-2]['checked']
                        break
                    assert ok and not error and saved, str(e)[-500:]
                    state = state['run']
                    assert captured == int(browser)
                    assert state['id'] == ident and '+fixed' in state['patch']
                    assert [t['role'] for t in state['usage']] == ['coding','review']
                    assert state['turns'][-1]['role'] == 'review'
                    if not claude:
                        assert state['factoryProfile'] == row['factoryProfile']
                        assert state['usage'][0]['model'] == 'builder'
                    if claude:
                        receipt = state['usage'][-1]
                        assert receipt['model'] == 'claude-opus' and receipt['tokens'] == 24
                        assert receipt['breakdown'] == dict(uncached=10, cached=10, output=4)
                        assert not state['turns'][-1].get('threadId')
                        assert state['turns'][-1]['output'] == 'Reviewed independently.'
                        assert 'fixture-private-canary' not in str(state)
                    break
                else:
                    assert 'Progress' in e, str(e)[-300:]
            assert read(connect('Release')) == {'Ready': 8}
        time.sleep(.25)
        assert not job.exists()
        print('PASS', 'Claude ' + claude if claude else 'Codex',
              'explicit cancellation' if stop else 'disconnect, reattach, offline completion, review, release')
    finally:
        if job.exists():
            read(connect('Stop'))


signal.alarm(120)
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve() / '.local/share/span-factory'
    root.mkdir(parents=True)
    shutil.copy2(BINARY, root/'runner')
    cli = root / 'codex-cli/CodexCLI.app/Contents/MacOS/codex'
    cli.parent.mkdir(parents=True)
    fixture = (ROOT/'tests/factory-implementation.cjs').read_text()
    pause = """
      const directory = require('node:path').resolve(__dirname,'../../../..')
      fs.writeFileSync(directory+'/started', String(process.pid))
      while (!fs.existsSync(directory+'/continue')) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30)
      }
    """
    cli.write_text(fixture.replace("      scenario = task.scenario",pause+"\n      scenario = task.scenario"))
    cli.chmod(0o700)
    repo = root / 'fixture'
    repo.mkdir()
    (repo/'hello').write_text('original\n')
    sp.run(['git','init','-q'],cwd=repo,check=True)
    sp.run(['git','add','hello'],cwd=repo,check=True)
    sp.run(['git','-c','user.name=Test','-c','user.email=test@example.com','-c','commit.gpgsign=false',
            'commit','-qm','Base'],cwd=repo,check=True)
    reviewer = root / 'fake-claude'
    reviewer.write_text("""#!/usr/bin/env python3
import json, sys, os
p = json.load(sys.stdin)
r = p['request']
assert '--no-session-persistence' in sys.argv and '--strict-mcp-config' in sys.argv
assert sys.argv[sys.argv.index('--tools')+1] == ''
assert sys.argv[sys.argv.index('--model')+1] == 'opus'
assert not os.path.exists('hello')
assert r['scope']['title'] == 'Change hello' and '+fixed' in r['patch']
assert r['testingReport'] and r['testingEvidence'] and r['outputSchema']['required']
assert 'hello' in r['changedFiles'] and 'threadId' not in str(r)
mode = p['instructions'].split('above.')[-1].strip().splitlines()[0]
def emit(**args):
    print(json.dumps(args))
emit(type='stream_event',event=dict(delta=dict(type='text_delta',text='fixture-private-canary')))
if mode == 'login':
    emit(type='result',subtype='error',is_error=True,result='fixture-private-canary')
    sys.exit(1)
if mode == 'partial': sys.exit(0)
if mode == 'tool': emit(type='assistant', message=dict(content=[dict(type='tool_use')]))
answer = dict(verdict='pass',report='Reviewed independently.',requirement='',lesson='',assessments=[])
if mode == 'invalid': del answer['report']
if mode == 'blocked': answer.update(verdict='blocked', report='Missing required evidence.')
emit(type='result',subtype='success',result=json.dumps(answer),
     usage=dict(input_tokens=3,cache_creation_input_tokens=7,cache_read_input_tokens=10,output_tokens=4))
""")
    reviewer.chmod(0o700)
    run(root, False)
    run(root, True)
    for case in ('pass', 'blocked', 'login', 'invalid', 'partial', 'tool'):
        run(root, False, claude=case)
    if os.getenv('SPAN_TEST_RECORDING') == '1':
        (root/'server').mkdir()
        shutil.copy2(ROOT/'server/factory-playwright.mjs',root/'server')
        (root/'node_modules').symlink_to(ROOT/'node_modules')
        home = root.parents[2]
        cache = Path('Library/Caches/ms-playwright')
        (home/cache).parent.mkdir(exist_ok=True, parents=True)
        (home/cache).mkdir(exist_ok=True)
        for path in (Path.home()/cache).iterdir():
            if path.name.startswith(('chromium_headless_shell-', 'ffmpeg-')):
                (home/cache/path.name).symlink_to(path)
        run(root, False, browser=True, claude='pass')
        print('PASS replayed offline WebM recording')
