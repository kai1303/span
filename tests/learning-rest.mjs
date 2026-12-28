import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { item } from './graph-retrieval-fixture.mjs'
const today = dateKey(new Date())
const items = [item('risk', 'vendor', 'Vendor delay', { health: 'High', target: moveDay(today, -2) })]
items.push(...Array.from({ length: 1000 - items.length }, (_, i) => item('issue', 'fill' + i, 'Task ' + i)))
const root = 'http://127.0.0.1:5188/api/v1/workspaces/personal'
const route = '/recommendation-rejections'
const plan = { key: 'Risk/' + 'a'.repeat(32), kind: 'date' }
await isolatedWorkspace(async (restart) => {
  const read = async () => (await fetch(root)).json()
  let tag = '"0"'
  async function send(path, body, code = 200, revision = tag, method = 'POST') {
    const start = performance.now()
    const r = await fetch(root + path, {
      method,
      headers: { 'content-type': 'application/json', ...(revision ? { 'if-match': revision } : {}) },
      body: body && JSON.stringify(body),
    })
    const text = await r.text()
    assert.equal(r.status, code, text.slice(0, 160))
    if (r.ok) tag = r.headers.get('etag')
    return performance.now() - start
  }
  await send('/imports', { items, descriptions: {} })
  await send(route, undefined, 405, tag, 'GET')
  await send(route, plan, 428, '')
  await send(route, plan, 412, '"0"')
  await send(route, { ...plan, unknown: true }, 422)
  await send(route, { ...plan, key: 'Risk/Vendor delay' }, 422)
  await send(route, { ...plan, kind: 'unknown' }, 422)
  const initial = await read()
  assert.equal(initial.revision, 1)
  const times = [],
    reversals = []
  for (let i = 0; i < 25; i++) {
    times.push(await send(route, plan))
    const id = Number(JSON.parse(tag))
    if (i === 0) {
      await restart()
      const { data } = await read()
      assert.equal(data.actions.length, 1)
      assert.equal(data.actions[0].field, 'rejected')
      assert.equal(data.actions[0].after, 'date')
      assert.equal(data.actions[0].record, '')
      assert.deepEqual(new Set(data.items), new Set(initial.data.items))
      await send(route, plan, 409)
      const other = await (await fetch(root.replace('/personal', '/ic'))).json()
      assert.ok(!other.data.actions?.length)
    }
    reversals.push(await send('/action-reversals', { id }))
  }
  const { data } = await read()
  assert.deepEqual(new Set(data.items), new Set(initial.data.items))
  assert.ok(data.actions.every((a) => a.undone))
  await send(route, plan)
  const approved = await fetch(root + '/risks/vendor', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'If-Match': tag, 'X-Span-Action': plan.key },
    body: JSON.stringify({ target: today }),
  })
  assert.equal(approved.status, 200)
  tag = approved.headers.get('etag')
  await send(route, plan)
  await send(route, plan, 409)
  for (const [path, sample] of [
    [route, times],
    ['/action-reversals', reversals],
  ]) {
    sample.sort((a, b) => a - b)
    const pct = (p) => +sample[Math.ceil(p * sample.length) - 1].toFixed(1)
    console.log('POST ' + path, '1000 records', {
      n: sample.length,
      p50: pct(0.5),
      p95: pct(0.95),
      max: pct(1),
      misses: sample.filter((t) => t >= 200).length,
    })
    assert.ok(sample.at(-1) < 200)
  }
})
