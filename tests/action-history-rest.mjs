import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { item } from './graph-retrieval-fixture.mjs'

const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
const key = 'Risk/' + 'a'.repeat(32)
await isolatedWorkspace(async (restart) => {
  let tag = '"0"'
  const timings = new Map()
  const revision = () => Number(JSON.parse(tag))
  async function request(path = '', method = 'GET', body, expected = 200, action, version = tag) {
    const start = performance.now()
    const response = await fetch(base + 'personal' + path, {
      method,
      body: JSON.stringify(body),
      headers:
        method === 'GET'
          ? {}
          : {
              'If-Match': version,
              'Content-Type': 'application/json',
              ...(action && { 'X-Span-Action': action }),
            },
    })
    const data = await response.json()
    assert.equal(response.status, expected, JSON.stringify(data).slice(0, 160))
    if (response.ok) {
      tag = response.headers.get('ETag')
      const label = method + ' ' + path
      if (!timings.has(label)) timings.set(label, [])
      timings.get(label).push(performance.now() - start)
    }
    return data
  }
  const risk = item('risk', 'r', 'New risk', { target: '2026-12-25' })
  const items = [risk, ...Array.from({ length: 999 }, (_, i) => item('issue', 'w' + i, 'Task ' + i))]
  await request('/imports', 'POST', { items, descriptions: {} })
  const reverse = (id, status, version) =>
    request('/action-reversals', 'POST', { id }, status, undefined, version)
  await request('/risks/r', 'PATCH', { title: 'Unsupported' }, 409, key)
  for (let i = 0; i < 20; i++) {
    const old = tag
    await request('/risks/r', 'PATCH', { target: '2026-12-28' }, 200, key)
    const id = revision()
    if (!i) {
      await restart()
      const { data } = await request()
      assert.equal(data.actions[0].id, id)
      assert.equal(data.actions[0].before, risk.target)
      await reverse(id, 412, old)
    }
    await reverse(id, 200)
    if (!i) await reverse(id, 409)
    await request('/action-comparisons', 'POST', { key: 'Duplicates/' + 'b'.repeat(32) })
  }
  await restart()
  const { data } = await request()
  assert.equal(data.actions.length, 40)
  assert.ok(data.actions[0].undone)
  assert.equal(data.items.find((r) => r.id === 'r').target, risk.target)
  await reverse(data.actions.at(-1).id, 409)
  await request('/risks/r', 'PATCH', { target: '2026-12-30' }, 200, key)
  const edited = revision()
  await request('/risks/r', 'PATCH', { title: 'Changed' })
  await reverse(edited, 409)
  const meeting = item('meeting', 'review', 'Review', { time: '10:00', minutes: 15, start: '2026-12-30' })
  await request('/meetings', 'POST', meeting, 201, key)
  await reverse(revision(), 200)
  await request('/meetings', 'POST', { ...meeting, id: 'linked' }, 201, key)
  const linked = revision()
  await request('/tasks', 'POST', item('issue', 'task', 'Follow up', { sourceId: 'linked' }), 201)
  await reverse(linked, 409)
  const result = (await request()).data
  assert.equal(result.items.find((r) => r.id === 'task').sourceId, 'linked')
  assert.ok(result.items.some((r) => r.id === 'linked'))
  assert.equal(result.items.find((r) => r.id === 'r').title, 'Changed')
  assert.equal(result.actions.find((a) => a.id === linked).undone, null)
  const other = await (await fetch(base + 'example')).json()
  assert.equal(other.data.actions?.length ?? 0, 0)
  for (const [path, times] of timings) {
    times.sort((a, b) => a - b)
    const pct = (n) => Number(times[Math.ceil(times.length * n) - 1].toFixed(1))
    console.log(path, {
      n: times.length,
      p50: pct(0.5),
      p95: pct(0.95),
      max: pct(1),
      misses: times.filter((t) => t >= 200).length,
    })
    assert.ok(times.at(-1) < 200)
  }
})
