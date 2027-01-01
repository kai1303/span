import { measuredTime, type modelRows, type Insight } from './metricAnalysis.ts'
import { compact, duration, mean, ratio, roles, usage, work, type SessionMetric as Row } from './metrics.ts'
import { stages, type AgentRole } from './model.ts'

export type StageScope = AgentRole | 'all'
export function stageSessions(rows: Row[], scope: StageScope) {
  return scope === 'all'
    ? rows
    : rows.filter((r) => r.turns.some((t) => t.role === scope && !t.testPlan && !t.discussion))
}

export function prCost(rows: Row[]) {
  const eligible = rows.filter((row) => row.stage === 'approved' && row.pr != null)
  const samples = eligible.flatMap((row) => {
    const result = usage([row])
    return result.complete == null || !result.receipts.length ? [] : [{ row, tokens: result.complete }]
  })
  return { eligible: eligible.length, samples, average: mean(samples.map((s) => s.tokens)) }
}

export function utilization(rows: Row[]) {
  const sessions = rows.filter((r) => r.stage === 'approved')
  const samples = sessions.flatMap((row) => {
    const time = measuredTime(row)
    if (!time || !time.parts.total) return []
    const { active, testing, queue, approval, other } = time.parts
    return [
      { row, working: active + testing - time.retry, retry: time.retry, queue, waiting: approval, other },
    ]
  })
  function part(key: Exclude<keyof (typeof samples)[number], 'row'>, label: string, color: string) {
    return {
      key,
      label,
      color,
      value: samples.reduce((n, s) => n + s[key], 0),
      rows: samples.filter((s) => s[key] > 0).map((s) => s.row),
    }
  }
  const data = [
    part('working', 'Working', '#39d6ba'),
    part('retry', 'Retrying', '#dfaa68'),
    part('waiting', 'Waiting for approval', '#a198ef'),
    part('queue', 'Queued', '#63bde4'),
    part('other', 'Other time', '#8c9199'),
  ]
  const total = data.reduce((n, d) => n + d.value, 0)
  return {
    data,
    active: ratio(data[0].value + data[1].value, total),
    eligible: sessions.length,
    count: samples.length,
  }
}

// Use the same sessions for both axes and the review outcome.
export function modelPoint(group: ReturnType<typeof modelRows>[number]) {
  const samples = group.samples.filter(
    (s) => s.ms != null && s.tokens != null && (s.passed != null || s.row.stage === 'failed'),
  )
  if (!samples.length) return null
  return {
    tokens: mean(samples.map((s) => s.tokens))!,
    ms: mean(samples.map((s) => s.ms))!,
    success: ratio(samples.filter((s) => s.passed != null).length, samples.length)!,
    rows: samples.map((s) => s.row),
  }
}

export function periodInsights(rows: Row[], prior: Row[]): Insight[] {
  const results: Insight[] = []
  const current = prCost(rows),
    before = prCost(prior)
  if (
    current.samples.length >= 5 &&
    before.samples.length >= 5 &&
    before.average &&
    current.average != null &&
    current.average / before.average >= 1.1
  ) {
    const change = Math.round((current.average / before.average - 1) * 100)
    results.push({
      title: 'Tokens per PR rose ' + change + '%',
      evidence: compact(before.average) + ' → ' + compact(current.average),
      description: 'Compare PRs above the previous average for repeated work and large inputs.',
      matches: current.samples.filter((s) => s.tokens > before.average!).map((s) => s.row),
      action: 'Inspect high usage',
    })
  }
  const slow = roles
    .flatMap((role, i) => {
      function measured(set: Row[]) {
        return set
          .flatMap((row) => {
            if (row.turns.some((t) => t.role === role && t.elapsedMs == null)) return []
            const ms = work(row, role)
            return ms == null ? [] : [{ row, ms }]
          })
          .sort((a, b) => a.ms - b.ms)
      }
      const a = measured(rows),
        b = measured(prior)
      if (a.length < 20 || b.length < 20) return []
      const p95 = a[Math.ceil(0.95 * a.length) - 1].ms,
        prev = b[Math.ceil(0.95 * b.length) - 1].ms
      if (!prev || p95 < prev * 1.2) return []
      return [
        { role, name: stages[i].name, p95, prev, matches: a.filter((s) => s.ms > prev).map((s) => s.row) },
      ]
    })
    .sort((a, b) => b.p95 - b.prev - (a.p95 - a.prev))[0]
  if (slow)
    results.push({
      title: slow.name + ' p95 work time rose ' + Math.round((slow.p95 / slow.prev - 1) * 100) + '%',
      evidence: duration(slow.prev) + ' → ' + duration(slow.p95),
      description: 'Check sessions above the previous 95th percentile for retries and long visits.',
      matches: slow.matches,
      focus: { role: slow.role },
      action: 'Inspect slow sessions',
    })
  return results
}
