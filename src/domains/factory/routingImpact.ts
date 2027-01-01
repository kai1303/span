import { firstResult, ratio, roles, type SessionMetric, type VisitMetric } from './metrics.ts'
import { minimumSamples } from './modelRecommendations.ts'
import { scopeKey, type RoutingRule } from './routingApproval.ts'
import { stages, type AgentRole } from './model.ts'

type Reason = NonNullable<VisitMetric['routingReason']>
export const fallbackNames: Record<Reason, string> = {
  modelUnavailable: 'Model unavailable',
  effortUnavailable: 'Effort unavailable',
  failedChecks: 'Failed checks',
  repair: 'Repair',
  reviewRetry: 'Review retry',
  testingRetry: 'Testing retry',
  previousFallback: 'Earlier fallback',
}

export function rolloutKey(rule: RoutingRule) {
  const { from, to } = rule.route
  return JSON.stringify([
    scopeKey(rule),
    rule.rolloutId ?? 'legacy',
    rule.share,
    from.model,
    from.effort,
    to.model,
    to.effort,
  ])
}

function sample(row: SessionMetric, role: AgentRole) {
  const visits = row.turns.flatMap((t, i) => (t.role === role && !t.discussion ? [i] : []))
  if (
    !visits.some((i) => !row.turns[i].automated) ||
    row.turns.some(
      (t) => t.implementationVisit != null && (t.role === role || visits.includes(t.implementationVisit)),
    )
  )
    return
  const charges = row.usage.filter(
    (u) => u.role === role && !(u.visit != null && row.turns[u.visit]?.discussion),
  )
  const valid = (n?: number | null) => n != null && Number.isSafeInteger(n) && n >= 0
  const covered =
    visits.every((i) => row.turns[i].automated || charges.some((c) => c.visit === i)) &&
    charges.every(
      (c) => c.visit != null && visits.includes(c.visit) && c.complete === true && valid(c.tokens),
    )
  const turns = visits.map((i) => row.turns[i])
  // Keep the quality measure aligned with the recommendation. Delivery can
  // fail independently after a successful review.
  const reviewed = row.turns.some((t) => t.role === 'review' && !t.discussion && t.passed === true)
  const first = reviewed
    ? !row.repairs.length && !row.turns.some((t) => t.role !== 'delivery' && t.passed === false)
    : row.stage === 'failed'
      ? false
      : null
  return {
    row,
    tokens: covered ? charges.reduce((sum, c) => sum + c.tokens!, 0) : null,
    ms: turns.every((t) => valid(t.elapsedMs)) ? turns.reduce((sum, t) => sum + t.elapsedMs!, 0) : null,
    first,
    tests: firstResult(row, 'testing'),
    reason: turns.find((t) => t.routingReason)?.routingReason,
  }
}
type Sample = NonNullable<ReturnType<typeof sample>>
type Group = { rule: RoutingRule; label: string; original: Sample[]; switched: Sample[] }

function summarize(samples: Sample[]) {
  const n = samples.length
  const complete = samples.filter((s) => s.tokens != null && s.ms != null)
  const tokens = complete.reduce((sum, s) => sum + s.tokens!, 0)
  const ms = complete.reduce((sum, s) => sum + s.ms!, 0)
  const rate = (k: 'first' | 'tests') =>
    ratio(samples.filter((s) => s[k]).length, samples.filter((s) => s[k] != null).length)
  const fallback = samples.filter((s) => s.reason)
  const reasons = Object.entries(fallbackNames).flatMap(([code, name]) => {
    const rows = fallback.filter((s) => s.reason === code).map((s) => s.row)
    return rows.length ? [{ name, rows }] : []
  })
  return {
    n,
    measured: complete.length,
    tokens: complete.length ? tokens / complete.length : null,
    ms: complete.length ? ms / complete.length : null,
    totalTokens: tokens,
    totalMs: ms,
    first: rate('first'),
    tests: rate('tests'),
    qualityComplete: samples.every((s) => s.first != null),
    testsComplete: samples.every((s) => s.tests != null),
    fallback: ratio(fallback.length, n),
    fallbackRows: fallback.map((s) => s.row),
    reasons,
    rows: samples.map((s) => s.row),
  }
}

function compare(group: Group, active: RoutingRule[]) {
  const a = summarize(group.original),
    b = summarize(group.switched)
  const { rule, label } = group
  const key = rolloutKey(rule)
  const approved = active.find((r) => rolloutKey(r) === key)
  const enough = rule.share !== 100 && Math.min(a.n, b.n) >= minimumSamples
  const measured = enough && a.measured === a.n && b.measured === b.n
  const firstDelta = enough && a.qualityComplete && b.qualityComplete ? b.first! - a.first! : null
  const testDelta = enough && a.testsComplete && b.testsComplete ? b.tests! - a.tests! : null
  const savedTokens = measured ? Math.round(a.tokens! * b.n - b.totalTokens) : null
  const savedMs = measured ? Math.round(a.ms! * b.n - b.totalMs) : null
  const stage = stages[roles.indexOf(rule.role)].name
  const advice = () => {
    const hold = 'Hold',
      rollback = 'Consider rollback'
    if (rule.share === 100) return [hold, 'No original group at 100% rollout']
    if (!enough) return [hold, 'Waiting for ' + minimumSamples + ' runs per group']
    if (firstDelta != null && firstDelta < 0) return [rollback, 'First-pass rate fell']
    if (rule.role !== 'review' && testDelta != null && testDelta < 0) return [rollback, 'Test pass rate fell']
    if (savedTokens == null || savedMs == null) return [hold, 'Usage or timing is incomplete']
    if (savedTokens <= 0) return [rollback, 'No token savings']
    if (savedMs < 0) return [rollback, 'Work time increased']
    if (firstDelta == null || (rule.role !== 'review' && testDelta == null))
      return [hold, 'Waiting for quality results']
    if (savedTokens < a.tokens! * b.n * 0.05) return [hold, 'Below 5% savings']
    return ['Consider increasing', 'Quality held with lower usage']
  }
  const [action, note] = advice()
  return {
    key,
    rule,
    approved,
    stage,
    label,
    a,
    b,
    note,
    action: approved ? action : 'Ended',
    firstDelta,
    testDelta,
    savedTokens,
    savedMs,
  }
}

// Compare only tasks enrolled in the same approval. Never reclassify a fallback
// by the model on its receipt, or backfill the original group from past runs.
export function routingImpact(rows: SessionMetric[], active: RoutingRule[], role?: AgentRole) {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    if (
      !row.factoryProfile?.assignments ||
      !row.check ||
      row.specKit == null ||
      !['approved', 'review', 'failed'].includes(row.stage)
    )
      continue
    for (const r of role ? [role] : roles) {
      const assignment = row.factoryProfile.assignments[r]
      if (!assignment) continue
      const { rolloutId, route, share, selected } = assignment
      const s = sample(row, r)
      if (!s) continue
      const rule: RoutingRule = {
        role: r,
        repository: row.repository,
        profile: row.factoryProfile.name,
        check: row.check,
        specKit: row.specKit,
        rolloutId,
        route,
        share,
      }
      const key = rolloutKey(rule)
      const group = groups.get(key) ?? { rule, label: row.label, original: [], switched: [] }
      if (selected) group.switched.push(s)
      else group.original.push(s)
      groups.set(key, group)
    }
  }
  const results = [...groups.values()]
    .map((g) => compare(g, active))
    .sort(
      (x, y) =>
        Number(!!y.approved) - Number(!!x.approved) ||
        roles.indexOf(x.rule.role) - roles.indexOf(y.rule.role),
    )
  const sum = (key: 'savedTokens' | 'savedMs') => {
    const known = results.flatMap((r) => (r[key] == null ? [] : [r[key]]))
    return known.length ? known.reduce((a, b) => a + b, 0) : null
  }
  const switched = results.reduce((n, g) => n + g.b.n, 0)
  const fallback = results.reduce((n, g) => n + g.b.fallbackRows.length, 0)
  const compared = results.reduce((n, g) => n + (g.savedTokens == null ? 0 : g.b.n), 0)
  return { results, switched, fallback, compared, tokens: sum('savedTokens'), ms: sum('savedMs') }
}
