import { executionMetrics } from '../src/domains/factory/executionMetrics.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buckets,
  metricLabel,
  tokenShare,
  deliveriesByMode,
  dayOffset,
  firstPass,
  mode,
  period,
  recordingCoverage,
  summarize,
  tokenMix,
  usage,
  waiting,
  work,
} from '../src/domains/factory/metrics.ts'
import { uniqueReceipts } from '../src/domains/factory/usage.ts'

import {
  elapsedParts,
  focusedValues,
  bottlenecks,
  modelRows,
  matchedPolicies,
  repairCost,
  insights,
} from '../src/domains/factory/metricAnalysis.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'

const now = new Date(2026, 11, 31, 9, 20).getTime()
const row = (extra = {}) => ({
  id: 'a',
  stage: 'review',
  created: now,
  repository: 'repo',
  turns: [],
  usage: [],
  repairs: [],
  ...extra,
})
const visit = (role, extra = {}) => ({ role, attempt: 0, elapsedMs: 50, ...extra })
const receipt = (role, visit, extra = {}) => ({
  role,
  visit,
  auto: true,
  effort: 'high',
  tokens: 120,
  complete: true,
  breakdown: { cached: 80, uncached: 20, output: 20 },
  ...extra,
})

test('current and prior local start dates partition sessions, excluding other repos, discarded and future work', () => {
  for (const days of [7, 30, 90]) {
    const start = dayOffset(now, 1 - days)
    const rows = [
      row({ created: start }),
      row({ created: start - 1 }),
      row({ created: now + 1 }),
      row({ repository: 'other' }),
      row({ stage: 'discarded' }),
      row(),
    ]
    const current = period(rows, now, days, 'repo')
    assert.deepEqual(current, [rows[5], rows[0]])
    assert.deepEqual(period(rows, now, days, 'repo', true), [rows[1]])
    assert.equal(period(rows, now, days, 'all').length, 3)
    assert.deepEqual(
      buckets(current, now, days).flatMap((g) => g.sessions),
      [rows[0], rows[5]],
    )
  }
})

test('delivery, actual PR, duration and review evidence have separate denominators', () => {
  const reviewed = row({ turns: [visit('review', { passed: true })] })
  const local = row({ stage: 'approved', deliveredAt: now + 100 })
  const published = row({ ...reviewed, stage: 'approved', pr: 13, deliveredAt: now + 800 })
  const summary = summarize([local, published, row(), row({ stage: 'failed' }), reviewed])
  assert.equal(summary.delivered, 2)
  assert.equal(summary.prs, 1)
  assert.equal(summary.cycle, 800)
  assert.equal(summary.failed, 1)
  assert.deepEqual(summary.first, { passed: 2, total: 2, percent: 100 })
  assert.equal(firstPass(row()), null)
  assert.equal(summary.perFeature, null)
})

test('test plans, discussions and patch-only runs do not count as passed tests', () => {
  const repaired = row({
    repairs: ['checking'],
    turns: [
      visit('testing', { testPlan: true }),
      visit('testing', { discussion: true }),
      visit('testing', { passed: false, recording: false }),
      visit('testing', { attempt: 1, passed: true, recording: true }),
      visit('review', { passed: true }),
    ],
  })
  const summary = summarize([
    repaired,
    row({ turns: [visit('testing', { passed: null })] }),
    row({ turns: [visit('testing', { recording: true, passed: true })] }),
  ])
  assert.equal(summary.tests.percent, 50)
  assert.equal(summary.reviews.percent, 100)
  assert.equal(summary.first.percent, 0)
  assert.deepEqual(summary.recordings, { passed: 2, total: 2, percent: 100 })
})

test('recording coverage uses the latest check per session while first-pass results keep failures', () => {
  const failed = visit('testing', { recording: false, passed: false })
  const passed = visit('testing', { recording: true, passed: true })
  const recovered = row({
    turns: [failed, visit('testing', { discussion: true }), passed, visit('review', { passed: true })],
  })
  const regressed = row({ turns: [passed, failed, visit('testing', { testPlan: true })] })
  assert.equal(recordingCoverage(recovered), true)
  assert.equal(recordingCoverage(regressed), false)
  assert.equal(firstPass(recovered), false)
  assert.equal(summarize([recovered]).tests.percent, 0)
  assert.deepEqual(summarize([recovered, regressed, row()]).recordings, { passed: 1, total: 2, percent: 50 })
})

test('recording coverage never borrows a pass from a superseded patch or unmeasured rerun', () => {
  const passed = visit('testing', { recording: true })
  assert.equal(recordingCoverage(row({ turns: [passed], repairs: ['verifying'] })), null)
  for (const next of [
    visit('coding'),
    visit('testing', { recording: null }),
    visit('testing', { recording: true, elapsedMs: null }),
  ]) {
    assert.equal(recordingCoverage(row({ turns: [passed, next] })), null)
  }
  assert.equal(recordingCoverage(row({ turns: [passed, visit('testing', { discussion: true })] })), true)
})

test('known automatic zero, unknown usage and partial totals remain distinct', () => {
  const auto = row({ turns: [visit('testing', { automated: true })] })
  const partial = row({ turns: [visit('coding'), visit('review')], usage: [receipt('coding', 0)] })
  assert.equal(usage([auto]).complete, 0)
  assert.equal(usage([row()]).value, null)
  assert.equal(usage([partial]).value, 120)
  assert.equal(usage([partial]).complete, null)
  assert.equal(usage([partial], 'coding').complete, 120)
  assert.equal(usage([partial], 'review').value, null)
  assert.equal(mode(partial), 'Unknown')
  assert.equal(work(partial), 100)
  assert.equal(work(row()), null)
  assert.equal(waiting(auto, now), null)
  assert.equal(waiting(row({ timing: { waitMs: 100, waitingSince: now + 20 } }), now), 100)
  assert.equal(waiting(row({ timing: { waitMs: 100, waitingSince: now - 20 } }), now), 120)
})

test('Auto and Always High reflect worker policies, only repeated work counts as repair usage', () => {
  const turns = [
    visit('coding'),
    visit('testing', { automated: true }),
    visit('coding', { attempt: 1 }),
    visit('review', { attempt: 1 }),
    visit('delivery', { attempt: 1 }),
  ]
  const receipts = [receipt('coding', 0), receipt('coding', 2), receipt('review', 3), receipt('delivery', 4)]
  const run = row({ turns, usage: [...receipts, receipt('intake', null, { auto: false, effort: 'medium' })] })
  assert.equal(mode(run), 'Auto')
  const done = { ...run, stage: 'approved' }
  assert.deepEqual(deliveriesByMode([run, done, { ...run, stage: 'failed' }], 'Auto'), [done])
  assert.equal(mode(row({ turns, usage: receipts.map((r) => ({ ...r, auto: false })) })), 'Always High')
  assert.equal(usage([run], undefined, true).value, 120)
  assert.equal(usage([run]).value, 600)
})

test('token mix counts cached input once, drops invalid and duplicate breakdowns', () => {
  const a = receipt('coding', 0, { turn: 'a', thread: 't' })
  const duplicate = { ...a }
  const mix = tokenMix(
    uniqueReceipts({ usage: [a, duplicate, receipt('coding', 1, { turn: 'b', thread: 't', tokens: 20 })] }),
  )
  assert.deepEqual(mix, { cached: 80, uncached: 20, output: 20, hit: 80, measured: 1 })
  assert.equal(tokenMix(uniqueReceipts({ usage: [a, { ...duplicate, tokens: 119 }] })).measured, 0)
  assert.equal(tokenMix([{ ...a, complete: false }]).hit, null)
})

test('elapsed delivery time reconciles overlapping intervals, queue, decisions and untracked setup', () => {
  const delivered = row({
    stage: 'approved',
    timing: { queueMs: 10, waitMs: 20 },
    deliveredAt: now + 150,
    turns: [
      visit('testing', { started: now + 40 }),
      visit('coding', { started: now + 10 }),
      visit('review', { started: now + 100, elapsedMs: 20 }),
    ],
  })
  assert.deepEqual(elapsedParts(delivered), {
    total: 150,
    queue: 10,
    approval: 20,
    active: 70,
    testing: 30,
    other: 20,
  })
  assert.equal(elapsedParts({ ...delivered, timing: { waitMs: 0 } }), null)
  assert.equal(elapsedParts({ ...delivered, timing: { queueMs: 10, waitMs: 100 } }), null)
  assert.equal(elapsedParts({ ...delivered, stage: 'review' }), null)
})
test('a failed repair is charged once to the original model, including escalated effort', () => {
  const run = row({
    stage: 'failed',
    repairs: ['checking'],
    turns: [visit('coding'), visit('testing', { automated: true }), visit('coding', { attempt: 1 })],
    usage: [
      receipt('coding', 0, { model: 'Astra', effort: 'medium' }),
      receipt('coding', 2, { model: 'Luna', effort: 'high' }),
    ],
  })
  const models = modelRows([run], 'coding')
  assert.equal(models.length, 1)
  const [m] = models
  assert.deepEqual(
    [m.model, m.effort, m.avgTokens, m.avgTime, m.failures, m.retries, m.first.percent],
    ['Astra', 'medium', 240, 100, 1, 1, null],
  )
  assert.deepEqual(modelRows([run], 'testing'), [])
  assert.equal(modelRows([{ ...run, usage: run.usage.slice(0, 1) }], 'coding')[0].avgTokens, null)
  assert.equal(focusedValues(run, { role: 'coding' }).ms, 100)
  assert.equal(focusedValues(run, { repair: true }).tokens.value, 120)
  assert.equal(repairCost([run]).share, 50)
  assert.equal(repairCost([{ ...run, usage: run.usage.slice(0, 1) }]).share, null)
  const [slow] = bottlenecks([run])
  assert.deepEqual([slow.role, slow.share, slow.retryMs], ['coding', 66.7, 50])
})
test('policy insights require comparable deliveries and enough evidence on both sides', () => {
  const rows = exampleMetrics(now, []).filter((r) => r.pr)
  const pair = matchedPolicies(rows)
  assert.ok(pair.auto.length >= 3 && pair.high.length >= 3)
  const auto = pair.auto.slice(0, 3),
    high = pair.high.slice(0, 3)
  assert.equal(matchedPolicies([...auto, ...high.slice(0, 2)]), undefined)
  for (const attrs of [
    { check: 'patch' },
    { specKit: false },
    { repository: 'other' },
    { stage: 'review' },
    { pr: null },
    { usage: [] },
  ]) {
    assert.equal(matchedPolicies([...auto, ...high.map((r) => ({ ...r, ...attrs }))]), undefined)
  }
  assert.ok(
    insights([...auto, ...high]).some((f) => f.action === 'Compare deliveries' && f.matches.length === 6),
  )
  const sparse = insights([row(), row({ stage: 'failed' })])
  assert.ok(sparse.every((i) => i.matches.length && !i.description.includes('NaN')))
  assert.ok(!sparse.some((i) => i.title.includes('%')))
})

test('dashboard insights pair plain-language comparisons with numeric evidence and linked sessions', () => {
  const example = exampleMetrics(now, [])
  const findings = insights(example)
  assert.ok(findings.some((item) => item.action === 'Compare deliveries'))
  assert.ok(findings.some((item) => item.action === 'Inspect usage'))
  for (const item of findings) {
    assert.match(item.evidence, /[0-9]/)
    assert.ok(item.matches.length)
  }
})

test('metric labels retain zero, distinguish absent values and include units', () => {
  assert.equal(metricLabel(null, 'duration'), '—')
  assert.equal(metricLabel(0, 'count'), '0')
  assert.equal(metricLabel(84500, 'duration'), '1m 25s')
  assert.equal(metricLabel(84.5, 'percent'), '84.5%')
  assert.equal(tokenShare(12000, 48000), '12K · 25%')
  assert.equal(tokenShare(0, 0), '0')
})

test('command work counts each sandbox once and links to its own sessions', () => {
  const command = {
    id: 'build',
    elapsedMs: 10000,
    setupMs: 4000,
    passed: true,
    dependenciesCached: true,
    regression: true,
  }
  const covered = { id: 'typecheck', elapsedMs: 0, setupMs: 0, passed: true, coveredBy: 'build' }
  const measured = row({
    turns: [
      visit('intake', { intakeStepsAvoided: 3 }),
      visit('testing', { checks: [command, covered], attempt: 1 }),
      visit('testing', { checks: [command], discussion: true }),
      visit('testing', { checks: [command], testPlan: true }),
    ],
  })
  const missing = row({ id: 'old', turns: [visit('testing')] })
  const data = executionMetrics([measured, missing])
  assert.deepEqual([data.commands, data.covered, data.workMs, data.setupMs], [1, 1, 10000, 4000])
  assert.deepEqual([data.avoided, data.revisions, data.probes, data.passed, data.hitRate], [3, 1, 1, 1, 100])
  assert.equal(data.breakdown[1].sources, 'Build')
  assert.deepEqual(data.breakdown[1].rows, [measured])
  const finding = insights([measured, missing]).find((i) => i.action === 'Inspect verification')
  assert.deepEqual(finding.matches, [measured])
  assert.match(finding.description, /preparation/)
  const old = executionMetrics([missing])
  assert.equal(old.covered, null)
  assert.equal(old.hitRate, null)
  assert.equal(old.avoided, null)
})
