import { test } from 'node:test'
import assert from 'node:assert/strict'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { deliverySample } from './forecast-fixture.mjs'
import { moveDay, parseDay } from '../src/design-system/dates.ts'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { followupId, followupKey, recommend } from '../src/domains/workspace/recommendations.ts'
import { defaultChoice, operation } from '../src/domains/workspace/recommendationActions.ts'
import { verifyRecommendation } from '../src/domains/workspace/verifyRecommendation.ts'
import { outcomes } from '../src/domains/workspace/actionOutcomes.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'

const today = '2026-12-28'
const day = (delta) => moveDay(today, delta)
const risks = (items, claims = []) => dailyBriefing(items, today, claims, [])[0].items

test('forecast counts full local days, stable links and scheduled scope through the inclusive target', () => {
  const items = deliverySample(today)
  for (const [i, changes] of [
    { status: 'Canceled' },
    { status: 'Backlog' },
    { target: day(7) },
    { start: day(7) },
    { projectId: 'other' },
    { status: 'Completed', updated: parseDay(day(-4)).getTime() },
    { status: 'Completed', completedAt: parseDay(today).getTime() },
    { status: 'Completed', completedAt: parseDay(day(-15)).getTime() },
  ].entries())
    items.push(item('issue', 'extra' + i, 'Other', { status: 'Planned', projectId: 'rollout', ...changes }))
  const before = structuredClone(items)
  const [risk] = risks(items)
  assert.deepEqual(risk.forecast, {
    from: day(-14),
    through: day(-1),
    priorWeek: 2,
    recentWeek: 2,
    remaining: 4,
    target: day(6),
    kind: 'delay',
    projected: day(13),
    slipDays: 7,
    scopeGap: 2,
  })
  assert.equal(risk.impact, undefined)
  assert.deepEqual(items, before)
  items[0].target = day(13)
  assert.equal(risks(items.slice(0, 9)).length, 0)
  items[0].target = day(12)
  assert.equal(risks(items.slice(0, 9))[0].forecast.slipDays, 1)
})

test('thin history, one-off imports, hidden work and out-of-window projects cannot trigger a forecast', () => {
  for (const days of [
    [-14, -10, -1],
    [-8, -8, -1, -1],
    [-7, -6, -5, -4],
  ])
    assert.deepEqual(risks(deliverySample(today, days)), [])
  for (const patch of [
    { target: '' },
    { target: day(29) },
    { target: today },
    { status: 'Completed' },
    { status: 'Canceled' },
    { start: day(-13) },
  ]) {
    const items = deliverySample(today)
    Object.assign(items[0], patch)
    assert.deepEqual(risks(items), [])
  }
  const items = deliverySample(today)
  items.push(item('growth', 'private', 'Private'))
  items[1].sourceId = 'private'
  assert.deepEqual(risks(items), [])
  delete items[1].sourceId
  items[5].sourceId = 'private'
  assert.equal(risks(items)[0].forecast.remaining, 3)
  for (let i = 0; i < 30; i++) items.push({ ...items[6], id: 't' + i })
  assert.equal(risks(items)[0].forecast.projected, undefined)
  assert.equal(risks(items)[0].forecast.kind, 'delay')
})

test('a full week without completions after established activity signals a stall until work resumes', () => {
  const items = deliverySample(today, [-14, -11, -9, -8])
  const [risk] = risks(items)
  assert.equal(risk.forecast.kind, 'stall')
  assert.equal(risk.forecast.projected, undefined)
  assert.match(recommend(risk, today, items).steps, /next task/)
  items[0].target = day(15)
  assert.deepEqual(risks(items), [])
  items[0].target = day(6)
  Object.assign(items[5], { status: 'Completed', completedAt: parseDay(today).getTime() })
  assert.deepEqual(risks(items), [])
})

test('project warnings trace only approved dependencies, prioritize exposed deadlines and merge health flags', () => {
  const items = deliverySample(today)
  items.push(
    item('project', 'launch', 'Store launch', { target: day(8) }),
    item('commitment', 'guide', 'Publish guide', { projectId: 'rollout', target: day(15) }),
  )
  const claim = proof('depends', 'Store launch', 'project', 'depends on', 'Checkout migration', 'project', {
    subjectId: 'launch',
    objectId: 'rollout',
    relation: 'dependsOn',
    pattern: undefined,
  })
  for (const patch of [{ approved: false }, { conflict: true }, { validUntil: today }]) {
    assert.deepEqual(
      risks(items, [{ ...claim, ...patch }])[0].impact.affected.map((p) => p.id),
      ['guide'],
    )
  }
  const alerts = risks(items, [claim])
  assert.equal(alerts.length, 1)
  const [launch, guide] = alerts[0].impact.affected
  assert.equal(launch.id, 'launch')
  assert.match(launch.reason, /before the projected finish/)
  assert.doesNotMatch(guide.reason, /projected/)
  items[0].health = 'Off track'
  const [existing] = risks(items)
  assert.equal(risks(items).length, 1)
  assert.equal(existing.context, 'Off track')
  assert.deepEqual(existing.forecast, alerts[0].forecast)
})

test('approval rechecks current pace and the review remains open until the warning clears', async () => {
  const items = deliverySample(today)
  const [risk] = risks(items)
  const plan = recommend(risk, today, items)
  assert.equal(plan.kind, 'calendar')
  assert.equal(plan.deadline, day(6))
  assert.match(plan.steps, /defer 2 tasks/)
  const changed = structuredClone(items)
  changed[2].completedAt = parseDay(day(-6)).getTime()
  await assert.rejects(
    verifyRecommendation('/example', risk, changed, today, new AbortController().signal),
    /evidence changed/,
  )
  const now = parseDay(today)
  const key = await followupId(followupKey(risk))
  const choice = defaultChoice(plan, items, now)
  assert.throws(() => operation(plan, { ...choice, day: day(7) }, items, now, key), /deadline/)
  const { row } = operation(plan, choice, items, now, key)
  assert.equal(row.sourceId, 'rollout')
  items.push(row)
  const receipt = {
    id: 1,
    key: 'Risk/' + key.slice(0, 32),
    field: 'created',
    record: row.id,
    at: now.getTime(),
    updated: 0,
  }
  const outcome = (at = now.getTime()) => outcomes(items, [receipt], today, at)[0]
  assert.equal(outcome().state, 'Monitoring')
  assert.equal(outcome().canUndo, true)
  assert.equal(outcome(now.getTime() + 3600000).state, 'Follow up')
  items[0].target = day(13)
  assert.equal(outcome().state, 'Resolved')
  delete items[2].completedAt
  assert.equal(outcome().state, 'Unverified')
})

test('an attached Home forecast question includes the quantitative basis even behind a critical risk', () => {
  const items = deliverySample(today)
  items.push(item('risk', 'other', 'Critical risk', { health: 'Critical' }))
  const source = {
    items,
    today,
    role: 'em',
    page: readRoute('#/home').page,
    briefing: { changes: [], missing: [] },
  }
  const summary = evidence(source, 'Which projects are slipping?').summary
  assert.equal(summary.forecastCount, 1)
  assert.equal(summary.dailyBriefing.length, 1)
  assert.equal(summary.dailyBriefing[0].forecast.projected, day(13))
  assert.equal(summary.dailyBriefing[0].requiresApproval, true)
  assert.equal(evidence(source, 'Daily briefing').summary.dailyBriefing[0].title, 'Critical risk')
})
