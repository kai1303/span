import assert from 'node:assert/strict'
import { deliverySample } from './forecast-fixture.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { query } from '../server/clickhouse.ts'
import { item } from './graph-retrieval-fixture.mjs'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { followupId, followupKey } from '../src/domains/workspace/recommendations.ts'

const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
const today = dateKey(new Date())
const key = 'Risk/' + (await followupId(followupKey({ id: 'Risk:r', category: 'Risk' }))).slice(0, 32)
const times = []
await isolatedWorkspace(async (restart, database, stop) => {
  let tag = '"0"'
  async function write(path, body, method = 'POST', action) {
    const response = await fetch(base + 'personal/' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'If-Match': tag,
        ...(action && { 'X-Span-Action': action }),
      },
      body: JSON.stringify(body),
    })
    assert.equal(response.ok, true, (await response.text()).slice(0, 100))
    tag = response.headers.get('etag')
  }
  const report = async () => {
    const start = performance.now()
    const result = await fetch(base + 'personal/action-outcomes')
    assert.equal(result.status, 200)
    const data = await result.json()
    times.push(performance.now() - start)
    return data
  }
  async function checkOffline() {
    await stop()
    await assert.rejects(fetch(base + 'personal'))
    const { stdout, stderr } = await promisify(execFile)(process.execPath, ['server/outcome-job.mjs'], {
      env: { ...process.env, WORKSPACE_TEST_DB: database, SPAN_NODE: process.execPath },
      timeout: 15000,
    })
    assert.equal(stdout + stderr, '')
    const raw = await query(
      'SELECT argMax(payload,version) FROM ' +
        database +
        ".sync_log WHERE stream='action-outcomes/v1' FORMAT TabSeparatedRaw",
    )
    assert.doesNotMatch(raw, /Secret|private-text|rollout|Checkout migration/)
    const [, stored] = JSON.parse(raw)
    await restart()
    const current = await fetch(base + 'personal')
    assert.equal(current.headers.get('etag'), tag)
    const data = await report()
    assert.equal(data.checkedAt, stored.checkedAt)
    assert.equal(data.incomplete, false)
    assert.doesNotMatch(JSON.stringify(data), /Secret|private-text|Risk\//)
    assert.equal(data.observations, undefined)
    return { ...data, alerted: stored.alerted }
  }
  assert.equal((await report()).checkedAt, 0)
  const items = [
    item('project', 'p', 'Secret project'),
    item('risk', 'r', 'Secret blocker', {
      projectId: 'p',
      target: moveDay(today, -2),
      status: 'In Progress',
    }),
    item('commitment', 'c', 'Secret deadline', { target: moveDay(today, -2) }),
    ...deliverySample(today),
    ...Array.from({ length: 988 }, (_, i) => item('issue', 'i' + i, 'Task ' + i)),
  ]
  await write('imports', { items, descriptions: {} })
  const receipt = (state) =>
    write(
      'notification-reads',
      { '@briefing': { updated: Date.parse(today), reason: 'briefing', state } },
      'PATCH',
    )

  await receipt({ snoozedUntil: Date.now() + 3600000 })
  const first = await checkOffline()
  assert.equal(first.impacts, 1)
  assert.equal(first.forecasts, 1)
  assert.deepEqual(first.calibration, { samples: 0, tracked: 1, days: 0 })
  assert.deepEqual(first.results, [])
  assert.deepEqual(first.alerted, [])
  await write('risks/r', { target: today }, 'PATCH', key)
  await write('commitments/c', { target: moveDay(today, 1) }, 'PATCH', 'Commitment/' + 'c'.repeat(32))
  let outcome = await checkOffline()
  assert.equal(outcome.followups, 1)
  assert.deepEqual(outcome.alerted, [])
  assert.deepEqual(outcome.results.map((c) => c.state).sort(), ['Follow up', 'Monitoring'])
  await receipt('dismissed')
  assert.deepEqual((await checkOffline()).alerted, [])
  await receipt('unread')
  outcome = await checkOffline()
  const forecastKey =
    'Risk/' + (await followupId(followupKey({ id: 'Risk:rollout', category: 'Risk' }))).slice(0, 32)
  assert.deepEqual(outcome.alerted, [key, forecastKey].sort())
  const repeat = await checkOffline()
  assert.deepEqual(repeat.alerted, outcome.alerted)
  assert.deepEqual(repeat.calibration, first.calibration)
  assert.ok(repeat.checkedAt > outcome.checkedAt)
  for (let i = 0; i < 25; i++) assert.equal((await report()).checkedAt, repeat.checkedAt)
  await write('projects/rollout', { target: moveDay(today, 13) }, 'PATCH')
  await write('risks/r', { status: 'Completed' }, 'PATCH')
  outcome = await checkOffline()
  assert.equal(outcome.followups, 0)
  assert.equal(outcome.impacts, 0)
  assert.equal(outcome.forecasts, 0)
  assert.ok(outcome.results.some((r) => r.state === 'Resolved'))
  await write('action-reversals', { id: outcome.results.find((r) => r.state === 'Monitoring').id })
  outcome = await checkOffline()
  assert.ok(outcome.results.some((r) => r.state === 'Undone'))
  // The worker observes real lifecycle timestamps while the API is stopped.
  for (let i = 0; i < 4; i++) await write('tasks/work' + i, { status: 'Completed' }, 'PATCH')
  await write('projects/rollout', { status: 'Completed' }, 'PATCH')
  assert.deepEqual((await checkOffline()).calibration, {
    samples: 1,
    tracked: 0,
    days: 0,
    accuracy: { count: 1, meanAbsoluteDays: 13, withinTwoDays: 0, ranges: 0, inside: 0 },
  })
  await write('projects/rollout', { status: 'In Progress' }, 'PATCH')
  assert.equal((await checkOffline()).calibration.samples, 0)
  const ic = await (await fetch(base + 'ic/action-outcomes')).json()
  assert.deepEqual(ic.results, [])
  assert.ok(ic.checkedAt > 0)
  for (const space of ['example', 'ic-example'])
    assert.equal((await fetch(base + space + '/action-outcomes')).status, 404)
  assert.equal((await fetch(base + 'personal/action-outcomes?all')).status, 422)
  assert.equal((await fetch(base + 'personal/action-outcomes', { method: 'POST' })).status, 405)
  times.sort((a, b) => a - b)
  const pct = (f) => +times[Math.ceil(f * times.length) - 1].toFixed(1)
  console.log('GET action-outcomes, 1000 records', {
    n: times.length,
    p50: pct(0.5),
    p95: pct(0.95),
    max: pct(1),
    misses: times.filter((t) => t >= 200).length,
  })
  assert.ok(times.at(-1) < 200)
})
