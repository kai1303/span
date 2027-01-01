import { stages, type AgentRole } from './model.ts'
import { buckets, dayOffset, repaired, roles, usage, type SessionMetric as Row } from './metrics.ts'

// A later milestone also establishes earlier progress for older runs with incomplete history.
export function milestones(rows: Row[]) {
  const furthest = rows.map((row) =>
    row.pr
      ? 4
      : row.turns.reduce(
          (last, t) =>
            t.discussion || t.testPlan ? last : Math.max(last, Math.min(3, roles.indexOf(t.role))),
          0,
        ),
  )
  return ['Intake', 'Coding', 'Testing', 'Review', 'PR'].map((name, i) => ({
    name,
    rows: rows.filter((_, j) => furthest[j] >= i),
  }))
}

export const sorts = ['Time', 'Tokens', 'Retries'] as const
export function stageRanking(rows: Row[], now: number, days: number, sort: (typeof sorts)[number]) {
  const groups = buckets(rows, now, days)
  return roles.map((role, i) => {
    const matches = rows.filter(
      (r) => r.turns.some((t) => t.role === role) || r.usage.some((u) => u.role === role),
    )
    function read(batch: Row[]) {
      if (sort === 'Tokens') {
        const cost = usage(batch, role)
        return { value: cost.value, partial: !!cost.missing }
      }
      const visits = batch.flatMap((row) =>
        row.turns.filter((t) => t.role === role).map((turn) => ({ row, turn })),
      )
      if (sort === 'Retries')
        return {
          value: visits.length ? visits.filter(({ row, turn }) => repaired(row, turn)).length : null,
          partial: false,
        }
      const times = visits.flatMap(({ turn }) =>
        turn.elapsedMs != null && turn.elapsedMs >= 0 ? [turn.elapsedMs] : [],
      )
      return {
        value: times.length ? times.reduce((a, b) => a + b, 0) : null,
        partial: times.length !== visits.length,
      }
    }
    return {
      role,
      name: stages[i].name,
      rows:
        sort === 'Retries'
          ? matches.filter((row) => row.turns.some((t) => t.role === role && repaired(row, t)))
          : matches,
      ...read(matches),
      trend: groups.map((g) => read(g.sessions).value),
    }
  })
}

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
function calendar(now: number, days: number) {
  return Array.from({ length: days }, (_, i) => {
    const start = dayOffset(now, i - days + 1)
    return { label: shortDate.format(start), start, end: Math.min(now + 1, dayOffset(now, i - days + 2)) }
  })
}
// Use the same local dates in both charts. Keep partial weeks inside the period.
export function sessionStarts(rows: Row[], now: number, days: number) {
  const dates = calendar(now, days).map((day) => ({
    ...day,
    rows: [] as Row[],
    weekday: (new Date(day.start).getDay() + 6) % 7,
  }))
  const byDay = new Map(dates.map((day) => [day.start, day]))
  for (const row of rows) {
    if (row.created <= now) byDay.get(dayOffset(row.created, 0))?.rows.push(row)
  }
  const weeks: (typeof dates)[] = []
  for (const day of dates) {
    if (!weeks.length || day.weekday === 0) weeks.push([])
    weeks.at(-1)!.push(day)
  }
  const groups = days === 7 ? dates.map((day) => [day]) : weeks
  const cohorts = groups.map((group) => {
    const first = group[0].label
    const label = group.length === 1 ? first : first + ' – ' + group.at(-1)!.label
    const steps = milestones(group.flatMap((day) => day.rows))
    return { first, label, steps }
  })
  return { dates, weeks, cohorts }
}

export function reliability(rows: Row[], now: number, days: number, role: 'testing' | 'review') {
  const dates = calendar(now, days).map((day) => ({ ...day, passed: 0, total: 0, rows: new Set<Row>() }))
  for (const row of rows)
    for (const t of row.turns) {
      if (t.role !== role || t.testPlan || t.discussion || t.passed == null || t.started == null) continue
      const day = dates.find((d) => t.started! >= d.start && t.started! < d.end)
      if (!day) continue
      day.rows.add(row)
      day.total++
      if (t.passed) day.passed++
    }
  return dates
}
const minute = 60000
export const bands = ['10m+', '5–10m', '2–5m', '1–2m', '<1m']
type Sample = { row: Row; ms: number; started: number; role: AgentRole; attempt: number }
export function latency(rows: Row[], now: number, days: number, role: AgentRole | 'all') {
  const span = calendar(now, days)
  const width = days === 90 ? 7 : days === 30 ? 3 : 1
  const columns = span
    .filter((_, i) => i % width === 0)
    .map((day, i) => ({
      label: day.label,
      start: day.start,
      end: span[Math.min(days, (i + 1) * width) - 1].end,
      counts: bands.map(() => 0),
      samples: [] as Sample[],
    }))
  let missing = 0
  for (const row of rows)
    for (const t of row.turns) {
      if (t.testPlan || t.discussion || (role !== 'all' && t.role !== role)) continue
      if (
        t.started == null ||
        !Number.isFinite(t.started) ||
        t.elapsedMs == null ||
        !Number.isFinite(t.elapsedMs) ||
        t.elapsedMs < 0
      ) {
        missing++
        continue
      }
      const col = columns.find((c) => t.started! >= c.start && t.started! < c.end)
      if (!col) continue
      const ms = t.elapsedMs
      col.counts[[10, 5, 2, 1, 0].findIndex((m) => ms >= m * minute)]++
      col.samples.push({ row, ms, started: t.started, role: t.role, attempt: t.attempt })
    }
  return { columns, missing, width }
}
export function latencySummary(samples: Sample[]) {
  const values = samples.map((s) => s.ms).sort((a, b) => a - b)
  const percentile = (p: number) => values[Math.ceil(values.length * p) - 1] ?? null
  return {
    p50: percentile(0.5),
    p95: percentile(0.95),
    total: values.length,
    slow: values.filter((ms) => ms >= 10 * minute).length,
    rows: [...new Set(samples.map((s) => s.row))],
  }
}

export function modelCalls(rows: Row[]) {
  return rows.flatMap((row) =>
    row.usage.map((receipt, index) => ({
      id: JSON.stringify([row.id, index]),
      receipts: [receipt],
      role: receipt.role,
      retry:
        receipt.visit != null &&
        row.turns[receipt.visit]?.role === receipt.role &&
        repaired(row, row.turns[receipt.visit]),
      row,
      stage: stages[roles.indexOf(receipt.role)]?.name ?? 'Unknown',
      model: receipt.model || 'Unknown',
      effort: receipt.effort || 'Unknown',
      tokens: receipt.tokens,
      complete: receipt.complete,
    })),
  )
}

export function tokenAllocation(rows: Row[]) {
  return roles.map((role, i) => {
    const cost = usage(rows, role)
    const values = { other: 0, retry: 0, unlinked: 0 }
    const sessions = { other: new Set<Row>(), retry: new Set<Row>(), unlinked: new Set<Row>() }
    for (const row of rows)
      for (const receipt of row.usage) {
        const amount = receipt.tokens
        if (receipt.role !== role || amount == null || !Number.isSafeInteger(amount) || amount <= 0) continue
        const turn = receipt.visit == null ? undefined : row.turns[receipt.visit]
        const kind = turn?.role !== role ? 'unlinked' : repaired(row, turn) ? 'retry' : 'other'
        values[kind] += amount
        sessions[kind].add(row)
      }
    return { role, label: stages[i].name, total: cost.value, partial: !!cost.missing, values, sessions }
  })
}
