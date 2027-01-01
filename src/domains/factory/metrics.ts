import { stages, type AgentRole, type Run } from './model.ts'
import type { Invocation } from './usage.ts'

export type VisitMetric = {
  routingReason?:
    | 'modelUnavailable'
    | 'effortUnavailable'
    | 'failedChecks'
    | 'repair'
    | 'reviewRetry'
    | 'testingRetry'
    | 'previousFallback'
  issue?:
    | 'input'
    | 'startup'
    | 'remote'
    | 'browserPlan'
    | 'interrupted'
    | Partial<Record<'failed' | 'blocked' | 'timeout' | 'cancelled', string>>
  followUp?: boolean
  role: AgentRole
  attempt: number
  started?: number | null
  elapsedMs: number | null
  automated?: boolean
  implementationVisit?: number
  discussion?: boolean
  testPlan?: boolean
  passed?: boolean | null
  recording?: boolean | null
  checks?: import('./executionMetrics.ts').CommandMetric[]
  intakeStepsAvoided?: number
}
type Receipt = Omit<Invocation, 'thread' | 'turn'>

export type SessionMetric = {
  factoryProfile?: Run['factoryProfile']
  stageModels?: import('./stageModels.ts').StageModels
  id: string
  repository: string
  label: string
  created: number
  stage: Run['stage']
  check?: Run['check'] | null
  specKit?: boolean | null
  pr?: number | null
  deliveredAt?: number | null
  timing?: {
    queueMs?: number | null
    waitMs: number
    waitingSince?: number | null
    settled?: number | null
  } | null
  repairs: ('checking' | 'verifying')[]
  turns: VisitMetric[]
  usage: Receipt[]
}

export const roles = stages.map((s) => s.name.toLowerCase() as AgentRole)
const valid = (n?: number | null): n is number => n != null && Number.isSafeInteger(n) && n >= 0
export function mean(values: (number | null | undefined)[]) {
  const known = values.filter(valid)
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null
}
export function ratio(n: number, d: number) {
  return d ? Math.round((1000 * n) / d) / 10 : null
}
export function duration(ms: number | null) {
  if (ms == null) return '—'
  if (ms > 0 && ms < 1000) return '<1s'
  const seconds = Math.round(ms / 1000)
  if (seconds >= 86400) return Math.floor(seconds / 86400) + 'd ' + Math.floor((seconds / 3600) % 24) + 'h'
  if (seconds >= 3600) return Math.floor(seconds / 3600) + 'h ' + Math.floor((seconds / 60) % 60) + 'm'
  if (seconds >= 60) return Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
  return seconds + 's'
}
export const compact = (value: number | null) =>
  value == null ? '—' : value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })

export function dayOffset(now: number, days: number) {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
}
export function period(rows: SessionMetric[], now: number, days: number, repo: string, previous = false) {
  const start = dayOffset(now, 1 - (previous ? 2 : 1) * days)
  const end = previous ? dayOffset(now, 1 - days) : now + 1
  return rows
    .filter(
      (r) =>
        r.stage !== 'discarded' &&
        r.created >= start &&
        r.created < end &&
        (repo === 'all' || repo === r.repository),
    )
    .sort((a, b) => b.created - a.created)
}

export function tokenMix(receipts: Receipt[]) {
  let cached = 0,
    uncached = 0,
    output = 0,
    measured = 0
  for (const r of receipts) {
    const b = r.breakdown
    if (
      !b ||
      !valid(b.cached) ||
      !valid(b.uncached) ||
      !valid(b.output) ||
      b.cached + b.uncached + b.output !== r.tokens ||
      r.complete === false
    )
      continue
    cached += b.cached
    uncached += b.uncached
    output += b.output
    measured++
  }
  return { cached, uncached, output, measured, hit: ratio(cached, cached + uncached) }
}

// A retry can lead to a first Review or Delivery. Only repeated work is a repair cost.
export function repaired(row: SessionMetric, t?: VisitMetric) {
  if (!t?.attempt || t.discussion || t.testPlan || t.role === 'delivery') return false
  return row.turns.some(
    (before) =>
      before.role === t.role && before.attempt < t.attempt && !before.discussion && !before.testPlan,
  )
}

// Receipts in the metrics resource are unique. Missing visits cannot establish a zero.
export function usage(rows: SessionMetric[], role?: AgentRole, repairOnly = false) {
  let tokens = 0,
    measured = 0,
    missing = 0
  const receipts: Receipt[] = []
  for (const row of rows) {
    const covered = new Set<number>()
    for (const entry of row.usage) {
      if (role && entry.role !== role) continue
      const i = entry.visit
      const t = i == null ? undefined : row.turns[i]
      if (repairOnly && !repaired(row, t)) continue
      if (i != null && t?.role === entry.role) covered.add(i)
      receipts.push(entry)
      if (valid(entry.tokens)) {
        tokens += entry.tokens
        measured++
      }
      if (!valid(entry.tokens) || entry.complete === false) missing++
    }
    row.turns.forEach((t, i) => {
      if ((role && role !== t.role) || covered.has(i) || (repairOnly && !repaired(row, t))) return
      if (t.implementationVisit != null) return
      if (t.automated) measured++
      else missing++
    })
    if (!role && !repairOnly && !row.turns.length && !row.usage.length) missing++
  }
  const value = measured && valid(tokens) ? tokens : null
  return { value, missing, receipts, complete: missing ? null : value, mix: tokenMix(receipts) }
}

export function cycle(row: SessionMetric) {
  return row.pr && row.deliveredAt && row.deliveredAt >= row.created ? row.deliveredAt - row.created : null
}
export function waiting(row: SessionMetric, now: number) {
  const t = row.timing
  return t ? t.waitMs + (t.waitingSince == null ? 0 : Math.max(0, now - t.waitingSince)) : null
}
export function work(row: SessionMetric, role?: AgentRole) {
  const times = row.turns
    .filter((t) => !role || t.role === role)
    .map((t) => t.elapsedMs)
    .filter(valid)
  return times.length ? times.reduce((a, b) => a + b, 0) : null
}
export function mode(row: SessionMetric) {
  const used = row.usage.filter(
    (r) => r.visit != null && row.turns[r.visit]?.role === r.role && !row.turns[r.visit].discussion,
  )
  if (!used.length || used.some((r) => r.auto == null || r.complete === false) || usage([row]).missing)
    return 'Unknown'
  if (used.every((r) => r.auto)) return 'Auto'
  if (used.every((r) => !r.auto && r.effort === 'high')) return 'Always High'
  return 'Other'
}
// Compare the same endpoint for both policies. Open sessions have incomplete costs.
export function deliveriesByMode(rows: SessionMetric[], name: string) {
  return rows.filter((r) => r.stage === 'approved' && mode(r) === name)
}
export const finished = (r: SessionMetric) => r.stage === 'approved' || r.stage === 'review'
export function firstPass(r: SessionMetric) {
  if (!finished(r) || !r.turns.some((t) => t.role === 'review' && !t.discussion && t.passed === true))
    return null
  return !r.repairs.length && !r.turns.some((t) => t.passed === false)
}
export function firstResult(row: SessionMetric, role: 'testing' | 'review') {
  return row.turns.find((t) => t.role === role && !t.discussion && !t.testPlan)?.passed ?? null
}
export function recordingCoverage(r: SessionMetric) {
  // Each Testing visit already reports the outcome of its required recordings.
  // A rerun supersedes that outcome, even when the new result is still unknown.
  for (let i = r.turns.length - 1; i >= 0; i--) {
    const t = r.turns[i]
    if (t.discussion || t.testPlan) continue
    if (t.role === 'coding') return null
    if (t.role !== 'testing') continue
    if (t.attempt !== r.repairs.length || t.elapsedMs == null) return null
    return t.recording ?? null
  }
  return null
}
export function fraction(results: (boolean | null | undefined)[]) {
  const total = results.filter((v) => v != null).length
  const passed = results.filter(Boolean).length
  return { passed, total, percent: ratio(passed, total) }
}
function outcomes(rows: SessionMetric[], delivered: SessionMetric[]) {
  return {
    prs: delivered.filter((r) => r.pr).length,
    cycle: mean(delivered.map(cycle)),
    first: fraction(rows.map(firstPass)),
  }
}
export function summarize(rows: SessionMetric[]) {
  const delivered = rows.filter((r) => r.stage === 'approved')
  const repairs = rows.flatMap((r) => r.repairs)
  const tokens = usage(rows)
  return {
    sessions: rows.length,
    delivered: delivered.length,
    ...outcomes(rows, delivered),
    tests: fraction(rows.map((r) => firstResult(r, 'testing'))),
    reviews: fraction(rows.map((r) => firstResult(r, 'review'))),
    recordings: fraction(rows.map(recordingCoverage)),
    failed: rows.filter((r) => r.stage === 'failed').length,
    repairs,
    tokens,
    perFeature: mean(delivered.map((r) => usage([r]).complete)),
  }
}

export function buckets(rows: SessionMetric[], now: number, days: number) {
  const step = days === 90 ? 7 : days === 30 ? 3 : 1
  const groups = []
  for (let i = 1 - days; i <= 0; i += step) {
    const start = dayOffset(now, i)
    const end = dayOffset(now, Math.min(1, i + step))
    const sessions = rows.filter((r) => r.created >= start && r.created < end)
    const label = new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    groups.push({ label, sessions, start, end })
  }
  return groups
}

export function metricLabel(value: number | null, kind: 'duration' | 'percent' | 'tokens' | 'count') {
  if (value == null) return '—'
  switch (kind) {
    case 'duration':
      return duration(value)
    case 'percent':
      return value + '%'
    case 'tokens':
      return compact(value)
    case 'count':
      return value.toLocaleString('en-US')
  }
}
export function tokenShare(value: number | null, total: number | null) {
  if (value == null) return '—'
  return compact(value) + (total ? ' · ' + ratio(value, total) + '%' : '')
}
