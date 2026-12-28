import test from 'node:test'
import assert from 'node:assert/strict'
import { flowData, middle } from '../src/domains/insights/flowData.ts'
import { hour } from '../src/domains/insights/flowTypes.ts'
import { cycleBars, reviewGrid, journeyPaths } from '../src/domains/insights/flowSeries.ts'
import { flowMoves } from '../src/domains/insights/flowMoves.ts'
import { flowRequest } from '../src/domains/insights/flowRequest.ts'
import { insightView } from '../src/domains/insights/view.ts'
import { followUp } from '../src/domains/insights/moveRules.ts'

const today = '2026-12-27'
const range = insightView('insights', '', today)
const now = +new Date(today + 'T12:00')
const hours = (h) => now - h * hour
const seconds = (h) => hours(h) / 1000
const task = {
  kind: 'issue',
  status: 'Completed',
  id: 'work',
  title: 'Confidential-looking title',
  owner: 'a',
  projectId: 'p',
  labels: ['Demo/Server#7'],
  completedAt: hours(5),
}
const history = {
  work: [
    [hours(70), 'Backlog'],
    [hours(50), 'In Progress'],
    [hours(5), 'Completed'],
  ],
}
const service = {
  id: 'service',
  kind: 'service',
  service: { repository: 'https://github.com/demo/server.git', teamName: 'Payments' },
}
const deployment = {
  kind: 'deployment',
  id: 'd',
  deployment: {
    serviceId: 'service',
    at: hours(1),
    outcome: 'Deployed',
    environment: 'Production',
    revision: 'a123456',
  },
}
const pr = {
  number: 7,
  repo: 'demo/server',
  title: 'Internal details',
  created: seconds(38),
  requested: seconds(24),
  first: seconds(14),
  approved: seconds(7),
  merged: seconds(6),
  sha: 'a123456'.padEnd(40, '0'),
  changes: 1,
  partial: false,
  waiting: false,
  draft: false,
  pending: null,
}
const items = [task, service, deployment]
test('a trace joins explicit task labels to repository and the earliest successful production release', () => {
  const releases = [
    deployment,
    ...['Staging', 'Production', 'Production'].map((environment, i) => ({
      ...deployment,
      id: 'r' + i,
      deployment: {
        ...deployment.deployment,
        environment,
        revision: '#7',
        at: hours([5, 4, 3][i]),
        outcome: i === 1 ? 'Rolled back' : 'Deployed',
      },
    })),
  ]
  const data = flowData([task, service, ...releases], history, [pr], range, now, 'p', 'a')
  const j = data.merged[0]
  assert.equal(j.release.id, 'r2')
  assert.deepEqual(
    [j.pickup, j.review, j.merge, j.deploy, j.lead].map((ms) => ms / hour),
    [10, 7, 1, 3, 67],
  )
  assert.equal(data.done[0].cycle, 45 * hour)
  assert.equal(reviewGrid(data.merged, true)[0].name, 'Payments')
  assert.equal(reviewGrid(data.merged, false)[0].days[5].value, 10 * hour)
  assert.deepEqual(
    journeyPaths([j])[0].steps.map((n) => n.label),
    ['Changes requested', 'Approved after changes', 'Merged', 'Production'],
  )
  assert.equal(flowData(items, history, [pr], range, now, 'p', 'other').merged.length, 0)
})
test('unknown and ambiguous times are absent, not zero. Exact zero is retained', () => {
  const other = { ...pr, number: 8, requested: null, approved: null, partial: true }
  const none = flowData(items, history, [pr, other], range, now)
  assert.equal(none.merged[0].deploy, undefined)
  assert.equal(none.merged[1].pickup, undefined)
  assert.equal(middle(none.merged, 'pickup'), 10 * hour)
  assert.equal(cycleBars(none.merged, range, false).count, 1)
  assert.equal(cycleBars(none.merged, range, true).count, 0)
  const instant = flowData(items, {}, [{ ...pr, first: pr.requested }], range, now)
  assert.equal(middle(instant.merged, 'pickup'), 0)
  assert.equal(instant.merged[0].lead, undefined)
  assert.equal(instant.done[0].cycle, undefined)
  assert.equal(
    flowData(
      [task, service, { ...deployment, deployment: { ...deployment.deployment, at: hours(10) } }],
      history,
      [pr],
      range,
      now,
    ).merged[0].deploy,
    undefined,
  )
})
test('task history excludes private descendants, distinguishes reopening and measures the current WIP spell', () => {
  const active = { ...task, status: 'In Progress', completedAt: undefined }
  const secret = { ...active, id: 'secret', sourceId: 'note' }
  const records = [active, secret, { id: 'note', kind: 'growth' }]
  const events = [
    [hours(300), 'In Progress'],
    [hours(250), 'Completed'],
    [hours(169), 'In Progress'],
  ]
  const data = flowData(records, { secret: events, work: events }, [], range, now)
  assert.equal(data.wip.length, 1)
  assert.equal(data.wip[0].age, 169 * hour)
  assert.equal(data.wip[0].reopens, 1)
  assert.equal(flowMoves(data, false)[0].id, 'aging')
  assert.equal(flowData(records, { work: events }, [], range, now + 24 * hour).wip.length, 0)
  assert.equal(flowData(records, {}, [], range, now).aged.length, 0)
})
test('alerts use observed waits, sampled comparisons and thresholds. AI payload contains no titles or identities', () => {
  const waiting = {
    ...pr,
    number: 9,
    waiting: true,
    pending: seconds(24),
    merged: null,
    approved: null,
    first: null,
    requested: null,
  }
  const pulls = [waiting, { ...waiting, number: 10, pending: null }, { ...waiting, number: 11, draft: true }]
  for (let i = 0; i < 5; i++) {
    pulls.push({ ...pr, number: 20 + i, changes: i < 2 ? 1 : 0 })
    pulls.push({
      ...pr,
      number: 30 + i,
      created: seconds(220),
      merged: seconds(200),
      requested: seconds(211),
      approved: seconds(202),
      first: seconds(209),
    })
  }
  const data = flowData(items, history, pulls, range, now)
  const moves = flowMoves(data, true)
  assert.deepEqual(
    moves.map((m) => m.id),
    ['pickup', 'slowReview', 'rework'],
  )
  assert.equal(moves[0].journeys.length, 1)
  assert.match(followUp(moves[0]).body, /demo\/server#9/)
  assert.equal(
    flowMoves(data, false).some((m) => m.id === 'pickup'),
    false,
  )
  const payload = flowRequest(data, range, false)
  assert.equal(payload.context.current.pickup.medianHours, 10)
  assert.doesNotMatch(JSON.stringify(payload), /Internal details|Confidential|demo\/server|Payments|a123456/)
})
test('mean bars weight individual PRs, leave empty intervals blank and use local merge dates', () => {
  const data = flowData(
    [],
    {},
    [
      pr,
      { ...pr, number: 8 },
      {
        ...pr,
        number: 9,
        merged: seconds(25),
        created: seconds(50),
        requested: seconds(36),
        first: seconds(35),
        approved: seconds(30),
      },
    ],
    range,
    now,
  )
  const { bars, summary } = cycleBars(data.merged, range, false)
  assert.equal(bars.length, 7)
  assert.deepEqual(bars[0].values, {})
  assert.equal(bars.at(-1).rows.length, 2)
  assert.equal(summary.values.pickup, 7)
})

test('editing labels and reordering tasks leaves example durations unchanged', async () => {
  const { sampleFlow } = await import('../src/domains/workspace/sampleFlow.ts')
  const b = { ...task, id: 'second' }
  assert.deepEqual(
    sampleFlow([task, b], now, {}).history,
    sampleFlow([{ ...b, labels: ['Bug'] }, task], now, {}).history,
  )
})
