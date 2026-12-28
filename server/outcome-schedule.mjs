import { execFileSync, spawnSync } from 'node:child_process'
import {
  accessSync,
  constants,
  existsSync,
  realpathSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  renameSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin' || process.env.WORKSPACE_TEST_DB)
  throw Error('Install the schedule from your personal macOS account.')
const root = fileURLToPath(new URL('../', import.meta.url))
const agent = 'local.span.action-outcomes'
const domain = 'gui/' + process.getuid()
const folder = join(homedir(), 'Library', 'LaunchAgents')
const path = join(folder, agent + '.plist')
const command = process.argv[2]
const ctl = (...args) => execFileSync('/bin/launchctl', args, { stdio: 'inherit' })
if (!['install', 'remove'].includes(command)) throw Error('Choose install or remove.')
if (command === 'install') {
  accessSync(join(root, 'backend/target/release/workspace-api'), constants.X_OK)
  accessSync(join(root, 'server/check-outcomes.mjs'), constants.R_OK)
  accessSync(join(homedir(), 'Library/Application Support/Workspace-EM/password'), constants.R_OK)
  const node =
    ['/opt/homebrew/bin/node', '/usr/local/bin/node'].find(
      (file) => existsSync(file) && realpathSync(file) === process.execPath,
    ) ?? process.execPath
  const job = {
    Label: agent,
    ProgramArguments: [node, join(root, 'server/outcome-job.mjs')],
    WorkingDirectory: root,
    EnvironmentVariables: { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin' },
    RunAtLoad: true,
    StartInterval: 900,
    ProcessType: 'Background',
  }
  const xml = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '--', '-'], {
    input: JSON.stringify(job),
  })
  mkdirSync(folder, { recursive: true })
  const tmp = path + '.' + process.pid
  writeFileSync(tmp, xml, { mode: 0o600, flag: 'wx' })
  renameSync(tmp, path)
}
if (spawnSync('/bin/launchctl', ['print', domain + '/' + agent], { stdio: 'ignore' }).status === 0)
  ctl('bootout', domain + '/' + agent)
if (command === 'install') {
  ctl('bootstrap', domain, path)
  console.log('Span outcome checks scheduled every 15 minutes.')
} else if (existsSync(path)) {
  rmSync(path)
  console.log('Span background outcome checks removed.')
}
