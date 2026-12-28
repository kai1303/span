import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
await isolatedWorkspace(async () => {
  let tag = '"0"'
  const times = []
  const writes = []
  async function request(path, method = 'GET', body, status = 200, space = 'personal') {
    const start = performance.now()
    const res = await fetch(base + space + '/' + path, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'If-Match': tag },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (path === 'notification-reads' && res.ok) writes.push(performance.now() - start)
    if (path === 'ownership-changes' && space === 'personal' && method === 'GET')
      times.push(performance.now() - start)
    assert.equal(res.status, status, JSON.stringify(data).slice(0, 150))
    if (res.ok && space === 'personal') tag = res.headers.get('ETag')
    return data
  }
  const row = (kind, id, extra = {}) => ({ ...draftItem(kind), id, title: id, updated: Date.now(), ...extra })
  const items = [
    row('person', 'a'),
    row('person', 'b'),
    row('project', 'p', { owner: 'a' }),
    ...Array.from({ length: 997 }, (_, i) => row('issue', 'work-' + i, { owner: 'a' })),
  ]
  await request('imports', 'POST', { items, descriptions: {} }, 200)
  assert.deepEqual(await request('ownership-changes'), [])
  await request('projects/p', 'PATCH', { owner: 'b' })
  await request('projects/p', 'PATCH', { title: 'Rename' })
  for (let i = 0; i < 30; i++) {
    const changes = await request('ownership-changes')
    assert.equal(changes.length, 1)
    const { at, ...change } = changes[0]
    assert.ok(at > 0)
    assert.deepEqual(change, { id: 'p', before: 'a', after: 'b' })
  }
  for (const space of ['example', 'ic', 'ic-example'])
    assert.deepEqual(await request('ownership-changes', 'GET', undefined, 200, space), [])
  await request('ownership-changes', 'POST', {}, 405)
  await request('ownership-changes?all=true', 'GET', undefined, 422)
  const day = Date.parse('2026-12-27')
  for (let i = 0; i < 31; i++) {
    const receipt = { reason: 'briefing', updated: day, ...(i % 2 ? { state: 'dismissed' } : {}) }
    const saved = await request('notification-reads', 'PATCH', { '@briefing': receipt })
    assert.deepEqual(saved['@briefing'], receipt)
  }
  await request(
    'notification-reads',
    'PATCH',
    { '@briefing': { reason: 'briefing', updated: day - 86400000 } },
    409,
  )
  await request('notification-reads', 'PATCH', { '@briefing': { reason: 'risk', updated: day } }, 422)
  writes.sort((a, b) => a - b)
  console.log('PATCH notification-reads', {
    requests: writes.length,
    p50: writes[15],
    p95: writes[29],
    max: writes.at(-1),
    misses: writes.filter((t) => t >= 200).length,
  })
  assert.ok(writes.at(-1) < 200)
  times.sort((a, b) => a - b)
  console.log({
    requests: times.length,
    p50: times[15],
    p95: times[29],
    max: times.at(-1),
    misses: times.filter((t) => t >= 200).length,
  })
  assert.ok(times.at(-1) < 200)
})
