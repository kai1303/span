import { buckets, mean, mode, summarize, waiting, type SessionMetric } from './metrics.ts'
import { lead } from './metricAnalysis.ts'

export const sections = ['Overview', 'Bottlenecks', 'Token efficiency', 'Models', 'Quality'] as const
export type Section = (typeof sections)[number]

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

// Apply the same denominators to a time bucket and the whole selected period.
export function headlineValues(rows: SessionMetric[], now: number, section: Section) {
  const data = summarize(rows)
  const policies = section === 'Models' ? rows.map(mode) : []
  return {
    prs: data.prs,
    cycle: data.cycle,
    first: data.first.percent,
    passed: data.first.passed,
    reviewed: data.first.total,
    repairs: data.repairs.length,
    failed: data.failed,
    tokens: data.tokens.value,
    missing: data.tokens.missing,
    perFeature: data.perFeature,
    cached: data.tokens.mix.hit,
    input: data.tokens.mix.cached,
    uncached: data.tokens.mix.uncached,
    lead: mean(rows.map(lead)),
    queue: mean(rows.map((r) => r.timing?.queueMs)),
    wait: mean(rows.map((r) => waiting(r, now))),
    auto: policies.filter((m) => m === 'Auto').length,
    high: policies.filter((m) => m === 'Always High').length,
    unknown: policies.filter((m) => m === 'Unknown').length,
  }
}

export function headlineTrends(rows: SessionMetric[], now: number, days: number, section: Section) {
  return buckets(rows, now, days).map(({ sessions, start, end }) => ({
    label: shortDate.formatRange(start, end - 1),
    ...headlineValues(sessions, now, section),
  }))
}
