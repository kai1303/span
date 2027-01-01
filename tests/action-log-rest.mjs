import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { item } from './graph-retrieval-fixture.mjs'

await isolatedWorkspace(async () => {
  const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
  const root = base + 'personal'
  let etag = '"0"'
  async function write(path, method, body) {
    const response = await fetch(root + path, {
      method,
      headers: { 'If-Match': etag, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert.ok(response.ok, await response.text())
    etag = response.headers.get('etag')
  }
  async function activity(path = root + '/activity') {
    const response = await fetch(path)
    assert.equal(response.status, 200, path)
    return response.json()
  }
  assert.equal((await fetch(root + '/activity?offset=-1')).status, 400)
  assert.equal((await fetch(root + '/activity', { method: 'POST' })).status, 405)
  const items = Array.from({ length: 1000 }, (_, i) => item('issue', 'log-' + i, 'Sample ' + i))
  await write('/imports', 'POST', { items, descriptions: {} })
  await write('/tasks/log-1', 'PATCH', { title: 'Renamed', status: 'Completed' })
  const first = await activity()
  assert.equal(first.more, true)
  assert.equal(first.entries.length, 100)
  const [change] = first.entries
  assert.equal(change.operation, 'updated')
  assert.equal(change.record, 'log-1')
  assert.equal(change.revision, 2)
  assert.ok(change.at > 0)
  assert.deepEqual(change.fields, ['status', 'title'])
  assert.ok(first.entries.slice(1).every((e) => e.operation === 'created'))
  assert.ok(!JSON.stringify(first).includes('Renamed'))
  assert.equal((await activity(root + '/activity?offset=1000')).entries.length, 1)
  for (const space of ['example', 'ic', 'ic-example']) {
    assert.deepEqual((await activity(base + space + '/activity')).entries, [])
  }
  await write('/tasks/log-1', 'DELETE')
  const removed = (await activity()).entries[0]
  assert.equal(removed.operation, 'deleted')
  assert.equal(removed.kind, 'issue')
  assert.equal(removed.record, null)
  await write('/tasks', 'POST', items[1])
  const reused = (await activity()).entries
  assert.equal(reused[0].operation, 'created')
  assert.equal(reused.filter((entry) => entry.record === 'log-1').length, 1)
  const samples = []
  for (let i = 0; i < 30; i++) {
    const start = performance.now()
    await activity(root + '/activity?offset=' + (i % 10) * 100)
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  console.log('GET /activity · 1000 tasks · 30 reads · ms', {
    p50: samples[14],
    p95: samples[28],
    max: samples[29],
    misses: samples.filter((n) => n >= 200).length,
  })
  assert.ok(samples[29] < 200)
})
