import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deliverySample } from './forecast-fixture.mjs'
import { item } from './graph-retrieval-fixture.mjs'
import { moveDay, parseDay } from '../src/design-system/dates.ts'
import { observeDelivery, calibrate } from '../src/domains/delivery/calibration.ts'
import { deliveryForecast, measureDelivery } from '../src/domains/delivery/forecast.ts'
import { simulate, baseline } from '../src/domains/delivery/simulation.ts'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { followupKey, followupId } from '../src/domains/workspace/recommendations.ts'
import { learnPreferences, rankedActions } from '../src/domains/workspace/learning.ts'
import { matchActions, outcomes } from '../src/domains/workspace/actionOutcomes.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { verifyRecommendation } from '../src/domains/workspace/verifyRecommendation.ts'
import { visibleKnowledge } from '../src/domains/workspace/knowledgeMap.ts'
const today = '2026-12-28',
  day = (n) => moveDay(today, n),
  at = (n) => parseDay(day(n)).getTime()
const fixture = () =>
  Array.from({ length: 5 }, (_, i) =>
    deliverySample(today).map((r) => ({
      ...r,
      id: r.id + '-' + i,
      projectId: r.projectId ? r.projectId + '-' + i : '',
    })),
  ).flat()
const train = async () => {
  const items = fixture()
  const initial = await observeDelivery(items, today, at(0))
  const repeated = await observeDelivery(items, day(1), at(1), initial.observations)
  assert.deepEqual(repeated, initial)
  assert.doesNotMatch(JSON.stringify(repeated), /rollout|Checkout|work0/)
  const done = items.map((r) => ({
    ...r,
    status: 'Completed',
    completedAt: r.completedAt ?? at(17) + Number(r.id.split('-').at(-1)) * 60000,
  }))
  const learned = await observeDelivery(done, day(18), at(18), initial.observations)
  return { learned, items, done, initial }
}
test('forecast fits one frozen baseline per stable project and validates the correction on later completions', async () => {
  const { learned, done } = await train()
  assert.deepEqual(learned.calibration, {
    days: 2,
    samples: 5,
    tracked: 0,
    accuracy: { count: 5, meanAbsoluteDays: 4, withinTwoDays: 0, ranges: 0, inside: 0 },
    baselineError: 4,
    adjustedError: 2,
  })
  assert.deepEqual(await observeDelivery(done, day(20), at(20), learned.observations), learned)
  assert.equal((await observeDelivery(done, day(182), at(182), learned.observations)).calibration.samples, 0)
  assert.equal((await observeDelivery(done, day(20), at(20))).calibration.days, 0)
  const items = deliverySample(today)
  const base = deliveryForecast(items[0], items, today)
  const adjusted = deliveryForecast(items[0], items, today, learned.calibration)
  assert.equal(base.slipDays, 7)
  assert.equal(adjusted.slipDays, 9)
  assert.equal(adjusted.scopeGap, 3)
  assert.equal(adjusted.adjustment, 2)
  assert.equal(
    simulate(items, [], baseline(items[0]), today, learned.calibration).after.own.finish,
    adjusted.projected,
  )
  assert.equal(
    dailyBriefing(items, today, [], [], learned.calibration)[0].items[0].forecast.projected,
    adjusted.projected,
  )
  const sparse = deliverySample(today, [-8, -1])
  assert.equal(measureDelivery(sparse[0], sparse, today, learned.calibration).projected, undefined)
})
test('unverified, changed, removed and private work cannot train and reopening removes the sample', async () => {
  const { learned, done, initial } = await train()
  const privateRecord = item('growth', 'private', 'Private')
  const changed = done
    .map((r) =>
      r.id === 'rollout-0'
        ? { ...r, status: 'In Progress', completedAt: undefined }
        : r.id === 'rollout-1'
          ? { ...r, sourceId: 'private' }
          : r.id === 'work0-2'
            ? { ...r, status: 'Canceled' }
            : r.id === 'rollout-3'
              ? { ...r, completedAt: undefined }
              : r,
    )
    .filter((r) => r.id !== 'rollout-4')
  for (const previous of [learned, initial]) {
    const { calibration } = await observeDelivery(
      visibleKnowledge([...changed, privateRecord]),
      day(20),
      at(20),
      previous.observations,
    )
    assert.equal(calibration.samples, 0)
    assert.equal(calibration.days, 0)
  }
})
test('correction is bounded, conservative with thin history and disabled on regression', () => {
  const check = (errors) =>
    calibrate(errors.map((e, i) => ({ expected: day(30 * i), completed: at(30 * i + e) }))).days
  assert.equal(calibrate(Array(5).fill({ expected: day(13), completed: at(17) })).days, 0)
  assert.equal(check([5, 5, 5, 5]), 0)
  assert.equal(check([6, 6, 6, -2, 0]), 0)
  assert.equal(check([12, 11, 13, 10, 8]), 3)
  assert.equal(check([-10, -10, -10, -10, -10]), -3)
})
const items = [item('risk', 'r', 'Review supplier', { target: day(-1), health: 'High' })]
const finding = dailyBriefing(items, today, [], [])[0].items[0]
const receipt = (id, field, state) => ({
  receipt: {
    id,
    field,
    at: id,
    key: 'Risk/' + id,
    record: 'r',
    after: field === 'created' ? 'meeting' : 'date',
  },
  state,
  row: items[0],
})
const track = (field, state) => [1, 2, 3].map((i) => receipt(i, field, state))
test('similar votes prefer safe alternatives only with support, and changed outcomes reverse that preference', () => {
  const pick = (rows) => rankedActions(finding, items, today, learnPreferences(rows)).best.plan.kind
  const approved = track('created', 'Monitoring')
  assert.equal(pick([]), 'date')
  assert.equal(pick(approved.slice(0, 2)), 'date')
  assert.equal(pick(approved), 'calendar')
  assert.equal(pick(track('created', 'Follow up')), 'date')
  assert.equal(pick(track('target', 'Follow up')), 'calendar')
  assert.equal(pick(track('target', 'Resolved')), 'date')
  assert.equal(pick(track('rejected', 'Rejected')), 'calendar')
  assert.equal(pick([...approved, ...approved].map((r) => ({ ...r, state: 'Undone' }))), 'date')
  assert.equal(pick(Array(20).fill(approved[0])), 'date')
  assert.equal(
    pick(approved.map((r) => ({ ...r, receipt: { ...r.receipt, key: 'Ownership/' + r.receipt.id } }))),
    'date',
  )
  assert.equal(learnPreferences([...approved, ...approved]).stats.get('Risk/calendar').approved, 3)
})
test('one explicit rejection demotes this finding, with no write from agent context or private history', async () => {
  const key = 'Risk/' + (await followupId(followupKey(finding))).slice(0, 32)
  const history = [{ id: 1, key, field: 'rejected', after: 'date', at: at(0), record: '' }]
  const checks = await matchActions(items, history, today, { changes: [], claims: [], missing: [] }, [], {
    claims: [],
    matches: new Map(),
  })
  const actions = outcomes(items, history, today, at(0), checks)
  assert.equal(actions[0].canUndo, true)
  assert.equal(actions[0].state, 'Rejected')
  const preferences = learnPreferences(actions, checks)
  const source = {
    items,
    today,
    preferences,
    role: 'em',
    page: readRoute('#/home').page,
    briefing: { changes: [], missing: [] },
  }
  const ctx = evidence(source, 'Daily briefing')
  assert.equal(ctx.summary.dailyBriefing[0].requiresApproval, true)
  assert.match(ctx.summary.dailyBriefing[0].suggestedAction, /Reserve 15/)
  assert.ok(!JSON.stringify(ctx).includes(key))
  history[0].undone = at(1)
  const restored = learnPreferences(outcomes(items, history, today, at(1), checks), checks)
  assert.equal(rankedActions(finding, items, today, restored).best.plan.kind, 'date')
})
test('changed forecast calibration invalidates a pending approval', async (t) => {
  const items = deliverySample(today)
  const risk = dailyBriefing(items, today, [], [])[0].items[0]
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(
      url.endsWith('/action-outcomes')
        ? { checkedAt: Date.now(), calibration: { samples: 6, tracked: 0, days: 2 } }
        : [],
    ),
  )
  await assert.rejects(
    verifyRecommendation('/personal', risk, items, today, new AbortController().signal),
    /evidence changed/,
  )
})
test('accuracy uses the original issued dates and the stored bounds, never a later recalibration', async () => {
  const { done, learned } = await train()
  const future = deliverySample(day(20))
  const first = await observeDelivery([...done, ...future], day(20), at(20), learned.observations)
  const saved = first.observations.find((o) => !o.completed)
  assert.equal(saved.expected, day(33))
  assert.equal(saved.issued, day(35))
  const finish = future.map((r) => ({ ...r, status: 'Completed', completedAt: r.completedAt ?? at(35) }))
  const result = await observeDelivery([...done, ...finish], day(36), at(36), first.observations)
  assert.equal(result.calibration.accuracy.count, 6)
  assert.equal(result.calibration.accuracy.withinTwoDays, 1)
  assert.equal(result.calibration.accuracy.meanAbsoluteDays, 20 / 6)
  assert.equal(result.calibration.accuracy.radiusDays, undefined)
  assert.equal(calibrate(result.observations.map(({ issued, ...rest }) => rest)).accuracy, undefined)
})
test('ranges require ten forecasts, respect dependency dates, and disappear without a measured pace', () => {
  const scores = Array.from({ length: 10 }, (_, i) => ({
    at: at(i * 12),
    expected: day(i * 12 + 4),
    issued: day(i * 12 + 7),
    completed: at(i * 12 + 7 + (i % 5)),
    radiusDays: 2,
  }))
  const c = calibrate(scores)
  assert.equal(calibrate(scores.slice(1)).accuracy.radiusDays, undefined)
  assert.deepEqual(c.accuracy, {
    count: 10,
    meanAbsoluteDays: 2,
    withinTwoDays: 6,
    ranges: 10,
    inside: 6,
    radiusDays: 3,
  })
  const items = deliverySample(today)
  const projected = deliveryForecast(items[0], items, today, c)
  assert.deepEqual(projected.historicalRange, {
    earliest: day(13 + c.days - 3),
    latest: day(13 + c.days + 3),
  })
  const upstream = deliverySample(today).map((r) => ({
    ...r,
    id: r.id + 'x',
    projectId: r.projectId ? 'rolloutx' : '',
    target: r.kind === 'project' ? day(17) : r.target,
  }))
  const changed = { ...baseline(items[0]), add: ['rolloutx'] }
  const plan = simulate([...items, ...upstream], [], changed, today, c)
  assert.equal(plan.after.own.historicalRange.earliest, day(17))
  assert.equal(plan.after.own.historicalRange.latest, day(13 + c.days + 3))
  assert.equal(simulate([...items, upstream[0]], [], changed, today, c).after.own.historicalRange, undefined)
  assert.equal(measureDelivery(items[0], [], today, c).historicalRange, undefined)
  const ctx = evidence(
    {
      items,
      today,
      role: 'em',
      page: readRoute('#/home').page,
      briefing: { changes: [], missing: [], calibration: c },
    },
    'Which projects are slipping?',
  )
  assert.deepEqual(ctx.summary.dailyBriefing[0].forecast.historicalRange, projected.historicalRange)
})
test('ranking explains ties, choices, rejections and checked outcomes separately', () => {
  const rank = (rows) => rankedActions(finding, items, today, learnPreferences(rows))
  assert.match(rank([]).reason, /default order/)
  assert.match(rank(track('created', 'Monitoring')).reason, /approvals and rejections/)
  assert.match(rank(track('target', 'Follow up')).reason, /checked outcomes/)
  assert.match(rank(track('target', 'Follow up')).explanation, /3 need follow-up/)
  assert.match(rank(track('created', 'Resolved')).explanation, /3 resolved/)
})
test('ten frozen forecasts enable a range, and a later miss counts against the original range', async () => {
  const items = [
    ...fixture(),
    ...fixture().map((r) => ({ ...r, id: r.id + 'b', projectId: r.projectId ? r.projectId + 'b' : '' })),
  ]
  const initial = await observeDelivery(items, today, at(0))
  const done = items.map((r) => ({
    ...r,
    status: 'Completed',
    completedAt:
      r.completedAt ??
      at(17) + Number(r.id.replace(/b$/, '').split('-').at(-1)) * 60000 + (r.id.endsWith('b') ? 1000 : 0),
  }))
  const more = deliverySample(day(18))
  const start = await observeDelivery([...done, ...more], day(18), at(18), initial.observations)
  const issued = start.observations.find((o) => !o.completed)
  assert.equal(issued.radiusDays, 4)
  assert.equal(issued.issued, day(33))
  const complete = more.map((r) => ({ ...r, status: 'Completed', completedAt: r.completedAt ?? at(38) }))
  const end = await observeDelivery([...done, ...complete], day(39), at(39), start.observations)
  assert.equal(end.calibration.accuracy.ranges, 1)
  assert.equal(end.calibration.accuracy.inside, 0)
})
