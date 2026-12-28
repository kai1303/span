import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { item } from './graph-retrieval-fixture.mjs'
import { scenarioSample } from './scenario-fixture.mjs'
import { baseline } from '../src/domains/delivery/simulation.ts'
import { followupId, followupKey } from '../src/domains/workspace/recommendations.ts'
const today = dateKey(new Date())
const items = scenarioSample(today)
items.push(...Array.from({ length: 1000 - items.length }, (_, i) => item('issue', 'fill' + i, 'Task ' + i)))
const root = 'http://127.0.0.1:5188/api/v1/workspaces/personal'
const route = '/delivery-scenarios'
const plan = {
  ...baseline(items[0]),
  day: today,
  evidence: [],
  target: moveDay(today, 13),
  defer: ['work0'],
  include: ['backlog'],
  add: ['ledger'],
}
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
  await send(route, { ...plan, evidence: [['store', 'rollout']] }, 409)
  await send(route, { ...plan, defer: ['done0'] }, 409)
  await send(route, { ...plan, add: ['store'] }, 422)
  await send(route, { ...plan, defer: ['work0', 'work0'] }, 409)
  await send(route, { ...plan, include: ['fill0'] }, 409)
  assert.equal((await read()).revision, 1)
  const times = [],
    reversals = []
  for (let i = 0; i < 25; i++) {
    times.push(await send(route, plan))
    const id = Number(JSON.parse(tag))
    if (i === 0) {
      await restart()
      const { data } = await read()
      assert.equal(data.actions.length, 1)
      assert.equal(
        data.actions[0].key,
        'Risk/' + (await followupId(followupKey({ id: 'Risk:rollout', category: 'Risk' }))).slice(0, 32),
      )
      assert.equal(data.items.find((r) => r.id === 'rollout').target, plan.target)
      assert.equal(data.items.find((r) => r.id === 'work0').target, '')
      assert.equal(data.items.find((r) => r.id === 'backlog').status, 'Planned')
      assert.equal(data.items.find((r) => r.sourceId === 'ledger').category, 'Dependency')
      await send(route, plan, 412, '"1"')
    }
    reversals.push(await send('/action-reversals', { id }))
    if (i === 0) {
      const { data } = await read()
      assert.equal(data.items.length, 1000)
      for (const id of ['rollout', 'work0', 'backlog']) {
        const row = data.items.find((r) => r.id === id)
        assert.deepEqual(
          { ...row, updated: 0 },
          items.find((r) => r.id === id),
        )
      }
    }
  }
  const cancel = {
    ...baseline(items.find((r) => r.id === 'store')),
    day: today,
    evidence: [],
    remove: ['depends'],
  }
  await send(route, cancel)
  assert.equal((await read()).data.items.find((r) => r.id === 'depends').status, 'Canceled')
  await send('/action-reversals', { id: Number(JSON.parse(tag)) })
  await send(route, plan)
  const id = Number(JSON.parse(tag))
  await send('/tasks/work0', { title: 'Changed later' }, 200, tag, 'PATCH')
  await send('/action-reversals', { id }, 409)
  assert.equal((await read()).data.items.find((r) => r.id === 'rollout').target, plan.target)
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
