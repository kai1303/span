import { labels, names } from './factoryProfiles.ts'
import { firstPass, fraction, mean, usage, work, type SessionMetric } from './metrics.ts'

export type ProfileFilter = keyof typeof labels | 'all'
export const profileKey = (r: SessionMetric) => r.factoryProfile?.name ?? 'legacy'
export function filterProfiles(rows: SessionMetric[], filter: ProfileFilter) {
  return filter === 'all' ? rows : rows.filter((r) => profileKey(r) === filter)
}
export function profileComparison(rows: SessionMetric[]) {
  return [...names, 'legacy' as const].flatMap((name) => {
    const sessions = filterProfiles(rows, name)
    if (!sessions.length) return []
    const settled = sessions.filter((r) => ['approved', 'review', 'failed', 'cancelled'].includes(r.stage))
    const times = settled
      .map((r) => (r.turns.some((t) => t.elapsedMs == null) ? null : work(r)))
      .filter((v) => v != null)
    const tokens = settled.map((r) => usage([r]).complete).filter((v) => v != null)
    return [
      {
        name,
        label: labels[name],
        sessions,
        ms: mean(times),
        timeCount: times.length,
        tokens: mean(tokens),
        tokenCount: tokens.length,
        first: fraction(settled.map(firstPass)),
        prs: settled.filter((r) => r.pr != null).length,
      },
    ]
  })
}

export const profileMeasures = ['Work time', 'Tokens', 'First pass'] as const
export type ProfileMeasure = (typeof profileMeasures)[number]

export function rankProfiles(rows: SessionMetric[], measure: ProfileMeasure) {
  const first = measure === 'First pass'
  const ranked = profileComparison(rows).map((g) => ({
    ...g,
    value: first ? g.first.percent : measure === 'Tokens' ? g.tokens : g.ms,
    measured: first ? g.first.total : measure === 'Tokens' ? g.tokenCount : g.timeCount,
  }))
  ranked.sort(({ value: a }, { value: b }) => {
    if (a == null || b == null) return Number(a == null) - Number(b == null)
    return first ? b - a : a - b
  })
  const max = first ? 100 : Math.max(0, ...ranked.map((g) => g.value ?? 0))
  return { ranked, max }
}
