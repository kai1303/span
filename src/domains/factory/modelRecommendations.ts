import { modelRows } from './metricAnalysis.ts'
import { firstResult, roles, type SessionMetric } from './metrics.ts'
import { stages, type AgentRole } from './model.ts'
import { modelLabel } from './modelTrends.ts'

export const minimumSamples = 10
const perGroup = 3
const tolerance = 1e-8
type Sample = ReturnType<typeof modelRows>[number]['samples'][number]
type Known = Sample & { tokens: number; ms: number }
type Route = {
  name: string
  choice: { model: string; effort: string }
  samples: Known[]
  cohorts: Map<string, Known[]>
}

function routesFor(rows: SessionMetric[], role: AgentRole): Route[] {
  return modelRows(rows, role)
    .flatMap(({ model, effort, samples }) => {
      if (
        !model.trim() ||
        model.toLowerCase() === 'unknown' ||
        ['unknown', 'auto'].includes(effort.toLowerCase())
      )
        return []
      const known = samples.filter((s): s is Known => {
        const { row, ms, tokens } = s
        if (
          !row.repository ||
          row.specKit == null ||
          !row.check ||
          !row.factoryProfile?.name ||
          ms == null ||
          ms < 0 ||
          tokens == null ||
          !Number.isSafeInteger(ms) ||
          !Number.isSafeInteger(tokens)
        )
          return false
        if (role === 'delivery' && row.stage === 'review') return false
        if (s.passed == null && row.stage !== 'failed') return false
        const test = firstResult(row, 'testing')
        if (test == null || (firstResult(row, 'review') == null && !(row.stage === 'failed' && !test)))
          return false
        // No safe split for shared implementation turns or unlinked stage receipts.
        return (
          !row.turns.some(
            (t) =>
              t.implementationVisit != null &&
              (t.role === role || row.turns[t.implementationVisit]?.role === role),
          ) &&
          row.usage.every((u) => u.role !== role || (u.visit != null && row.turns[u.visit]?.role === role))
        )
      })
      if (!known.length) return []
      const cohorts = new Map<string, Known[]>()
      for (const s of known) {
        const { repository, factoryProfile, check, specKit } = s.row
        const key = JSON.stringify([repository, factoryProfile!.name, check, specKit])
        const group = cohorts.get(key) ?? []
        group.push(s)
        cohorts.set(key, group)
      }
      return [
        { name: modelLabel(model) + ' · ' + effort, choice: { model, effort }, samples: known, cohorts },
      ]
    })
    .sort((a, b) => b.samples.length - a.samples.length)
}

const measures = ['tokens', 'ms', 'tests', 'first', 'passed', 'delivery'] as const
function totals(samples: Known[]) {
  const sums = { tokens: 0, ms: 0, tests: 0, first: 0, passed: 0, delivery: 0 }
  for (const s of samples) {
    sums.tokens += s.tokens
    sums.ms += s.ms
    sums.tests += Number(firstResult(s.row, 'testing') === true)
    // A later failure in Delivery does not undo a successful Review.
    const reviewed = s.row.turns.some((t) => t.role === 'review' && !t.discussion && t.passed === true)
    sums.first += Number(
      reviewed &&
        !s.row.repairs.length &&
        !s.row.turns.some((t) => t.passed === false && t.role !== 'delivery'),
    )
    sums.passed += Number(reviewed)
    sums.delivery += Number(s.row.stage === 'approved')
  }
  return sums
}

// Keep the observed workload mix. Each comparison group supplies its own
// alternative average, weighted by the original number of stage starts.
function compare(from: Route, to: Route, role: AgentRole) {
  const baseline: Known[] = [],
    other: Known[] = []
  const projected = totals([])
  for (const [key, a] of from.cohorts) {
    const b = to.cohorts.get(key)
    if (!b || Math.min(a.length, b.length) < perGroup) continue
    baseline.push(...a)
    other.push(...b)
    const sums = totals(b)
    for (const k of measures) projected[k] += (sums[k] * a.length) / b.length
  }
  const n = baseline.length
  if (Math.min(n, other.length) < minimumSamples) return null
  const observed = totals(baseline)
  const saved = observed.tokens - projected.tokens
  if (saved < 0) return null
  // Delivery cannot affect earlier tests. Compare outcomes downstream of the stage.
  let reason: string | null = null
  if (role !== 'delivery' && role !== 'review' && projected.tests + tolerance < observed.tests)
    reason = 'Lower test pass rate'
  else if (role !== 'delivery' && projected.first + tolerance < observed.first)
    reason = 'Lower first-pass rate'
  else if (role === 'delivery' && projected.delivery + tolerance < observed.delivery)
    reason = 'Lower delivery rate'
  else if (role !== 'delivery' && projected.passed + tolerance < observed.passed)
    reason = 'Lower review pass rate'
  else if (projected.ms > observed.ms + tolerance) reason = 'Longer work time'
  else if (!observed.tokens || saved / observed.tokens < 0.05) reason = 'Under 5% token savings'
  return {
    from: from.name,
    to: to.name,
    route: { from: from.choice, to: to.choice },
    observed,
    projected,
    saved,
    n,
    peerCount: other.length,
    reason,
    confidence: Math.min(n, other.length) >= 30 ? 'Larger sample' : 'Limited sample',
    rows: [...baseline, ...other].map((s) => s.row),
  }
}

export function modelRecommendations(rows: SessionMetric[], scope?: AgentRole) {
  return roles.flatMap((role, i) => {
    if (scope && role !== scope) return []
    const routes = routesFor(rows, role)
    const pairs = routes
      .flatMap((from) =>
        routes.flatMap((to) => {
          if (from === to) return []
          const comparison = compare(from, to, role)
          return comparison ? [comparison] : []
        }),
      )
      .sort((a, b) => b.saved - a.saved)
    const match = pairs.find((p) => !p.reason) ?? pairs[0]
    const reason = match
      ? match.reason
      : routes.length === 0
        ? 'No comparable results'
        : routes.length === 1
          ? 'Only one measured route'
          : 'Too few matched sessions'
    return [{ role, stage: stages[i].name, baseline: match?.from ?? routes[0]?.name, reason, match }]
  })
}

export type Recommendation = ReturnType<typeof modelRecommendations>[number]
export function routingPreview(items: Recommendation[], share: number) {
  if (!Number.isFinite(share) || share < 0 || share > 100)
    throw new RangeError('Routing share must be between 0 and 100')
  const observed = { tokens: 0, ms: 0 },
    projected = { tokens: 0, ms: 0 }
  let starts = 0
  for (const { match, reason } of items) {
    if (reason || !match) continue
    starts += match.n
    for (const k of ['tokens', 'ms'] as const) {
      observed[k] += match.observed[k]
      projected[k] += match.observed[k] + ((match.projected[k] - match.observed[k]) * share) / 100
    }
  }
  return { observed, projected, starts }
}
