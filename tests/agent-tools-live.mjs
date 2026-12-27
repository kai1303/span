// Opt-in. Uses the CLI account on this machine with a disposable API and synthetic files only.
import assert from 'node:assert/strict'
import { readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { answerText } from '../src/shell/agentClient.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

const endpoint = 'http://127.0.0.1:5188/api/v1/workspaces/example/answers'
async function turn(question, toolFiles) {
  const started = performance.now()
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, toolFiles }),
    signal: AbortSignal.timeout(120000),
  })
  const headers = performance.now() - started
  let snapshot,
    answer = ''
  const active = new Set()
  for await (const text of answerText(response, {
    onResponse(value) {
      snapshot = value
      for (const tool of value.tools) if (tool.status === 'running') active.add(tool.name)
    },
  }))
    answer += text
  const ms = Math.round(performance.now() - started)
  console.log({ headers: Math.round(headers), ms, active: [...active] })
  assert.ok(headers < 200)
  assert.ok(answer.trim())
  if (!toolFiles) {
    assert.equal(snapshot, undefined)
    return
  }
  const { folder, changes, files } = snapshot.outputs
  assert.equal(dirname(folder), resolve(tmpdir(), 'workspace-agent-tests', 'example'))
  try {
    assert.equal((await stat(folder)).mode & 0o077, 0)
    assert.ok(active.has('shell'))
    assert.ok(snapshot.tools.some((t) => t.name === 'shell' && t.result?.startsWith('Exit 0')))
    assert.equal(changes.length, 1)
    assert.equal(await readFile(resolve(folder, changes[0].path), 'utf8'), 'Ready\n')
    return { changes, files, active }
  } finally {
    await rm(folder, { recursive: true })
  }
}

await isolatedWorkspace(async () => {
  const one = await turn(
    'Use apply_patch to replace Draft with Ready in status.md, preserving the final newline. Verify by running cat status.md. Reply briefly.',
    [{ path: 'status.md', content: 'Draft\n' }],
  )
  assert.ok(one.active.has('fileChange'))
  assert.match(one.changes[0].patch, /-Draft\n\+Ready/)
  const two = await turn(
    'Run cp status.md copy.md in the shell and verify using cmp. Reply briefly.',
    one.files,
  )
  assert.equal(two.changes[0].kind, 'added')
  assert.equal(two.changes[0].path, 'copy.md')
  await turn('Reply with the single word OK.')
})
