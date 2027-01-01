import { executionMetrics } from './executionMetrics.ts'
import { stages, type AgentRole } from './model.ts'
import {
  firstPass,
  compact,
  duration,
  fraction,
  mean,
  mode,
  ratio,
  repaired,
  roles,
  usage,
  work,
  type SessionMetric as Row,
} from './metrics.ts'

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0)
export function lead(row: Row) {
  return row.stage === 'approved' && row.deliveredAt != null && row.deliveredAt >= row.created
    ? row.deliveredAt - row.created
    : null
}

// Attribute concurrent work once. Testing preparation runs alongside Coding.
export function elapsedParts(row: Row) {
  const result = measuredTime(row)
  return result?.parts ?? null
}
export function measuredTime(row: Row) {
  const total = lead(row)
  const t = row.timing
  if (
    total == null ||
    t?.queueMs == null ||
    t.waitingSince != null ||
    !row.turns.length ||
    t.queueMs < 0 ||
    t.waitMs < 0
  )
    return null
  const events: { at: number; testing: boolean; retry: boolean; delta: number }[] = []
  for (const v of row.turns) {
    if (v.discussion) continue
    if (v.started == null || v.elapsedMs == null || v.elapsedMs < 0) return null
    const start = Math.max(row.created + t.queueMs, v.started)
    const end = Math.min(row.created + total, v.started + v.elapsedMs)
    if (end <= start) continue
    const testing = v.role === 'testing' && !v.testPlan
    const retry = repaired(row, v)
    events.push({ at: start, testing, retry, delta: 1 }, { at: end, testing, retry, delta: -1 })
  }
  let last = row.created,
    workers = 0,
    retries = 0,
    retry = 0,
    checks = 0,
    active = 0,
    testing = 0
  for (const event of events.sort((a, b) => a.at - b.at)) {
    if (retries) retry += event.at - last
    if (event.retry) retries += event.delta
    if (workers) active += event.at - last
    else if (checks) testing += event.at - last
    if (event.testing) checks += event.delta
    else workers += event.delta
    last = event.at
  }
  const other = total - active - testing - t.queueMs - t.waitMs
  if (other < 0) return null
  return { retry, parts: { total, active, testing, queue: t.queueMs, approval: t.waitMs, other } }
}

export function bottlenecks(rows: Row[]) {
  const stageRows = stages.map(({ name, color }, i) => {
    const role = roles[i]
    const measured = rows.filter((r) => work(r, role) != null)
    const repeated = measured.filter((r) => r.turns.some((t) => t.role === role && repaired(r, t)))
    const values = measured.map((r) => work(r, role)!)
    const retryMs = sum(
      repeated.flatMap((r) =>
        r.turns.filter((t) => t.role === role && repaired(r, t)).map((t) => t.elapsedMs ?? 0),
      ),
    )
    return { name, color, role, measured, repeated, retryMs, avg: mean(values), time: sum(values) }
  })
  const total = sum(stageRows.map((s) => s.time))
  return stageRows.map((s) => ({ ...s, share: ratio(s.time, total) })).sort((a, b) => b.time - a.time)
}

export function repairCost(rows: Row[]) {
  const tokens = usage(rows)
  const repeated = usage(rows, undefined, true)
  const sessions = rows.filter((r) => r.turns.some((t) => repaired(r, t)))
  return {
    sessions,
    value: sessions.length ? repeated.value : rows.some((r) => r.repairs.length) ? null : 0,
    partial: !!repeated.missing,
    share:
      tokens.complete && !repeated.missing && repeated.value != null
        ? ratio(repeated.value, tokens.complete)
        : null,
  }
}

// Each session contributes once per stage. Charge all repeat visits to the initial
// model and effort, including escalations. Never split one visit's time per receipt.
export function modelRows(rows: Row[], role: AgentRole) {
  type Sample = {
    row: Row
    calls: number
    tokens: number | null
    ms: number | null
    repeated: boolean
    passed: boolean | null
  }
  const groups = new Map<string, { model: string; effort: string; samples: Sample[] }>()
  for (const row of rows) {
    if (!['approved', 'review', 'failed', 'cancelled'].includes(row.stage)) continue
    const visits = row.turns.flatMap((t, i) => (t.role === role && !t.discussion ? [i] : []))
    const first = visits.find((i) => !row.turns[i].automated)
    if (first == null) continue
    const linked = row.usage.filter((r) => r.role === role && r.visit != null && visits.includes(r.visit))
    const initial = linked.find((r) => r.visit === first)
    if (!initial?.model) continue
    const model = initial.model,
      effort = initial.effort || 'Unknown'
    const key = JSON.stringify([model, effort])
    const group = groups.get(key) ?? { model, effort, samples: [] }
    const values = visits.map((i) => row.turns[i].elapsedMs)
    const measured = visits.every(
      (i) =>
        row.turns[i].automated || linked.some((r) => r.visit === (row.turns[i].implementationVisit ?? i)),
    )
    const tokens =
      measured && linked.every((r) => Number.isSafeInteger(r.tokens) && r.tokens! >= 0 && r.complete === true)
        ? sum(linked.map((r) => r.tokens!))
        : null
    group.samples.push({
      row,
      calls: linked.length,
      tokens,
      ms: values.some((v) => v == null) ? null : sum(values.map((v) => v!)),
      repeated: visits.some((i) => repaired(row, row.turns[i])),
      passed: firstPass(row),
    })
    groups.set(key, group)
  }
  return [...groups.values()]
    .map(({ model, effort, samples }) => ({
      model,
      effort,
      samples,
      rows: samples.map((s) => s.row),
      avgTokens: mean(samples.map((s) => s.tokens)),
      measured: samples.filter((s) => s.tokens != null).length,
      avgTime: mean(samples.map((s) => s.ms)),
      failures: samples.filter((s) => s.row.stage === 'failed').length,
      cancelled: samples.filter((s) => s.row.stage === 'cancelled').length,
      retries: samples.filter((s) => s.repeated).length,
      first: fraction(samples.map((s) => s.passed)),
    }))
    .sort((a, b) => b.rows.length - a.rows.length)
}

export function matchedPolicies(rows: Row[]) {
  const groups = new Map<string, { auto: Row[]; high: Row[] }>()
  for (const row of rows) {
    if (
      lead(row) == null ||
      row.specKit == null ||
      !row.check ||
      firstPass(row) == null ||
      usage([row]).complete == null
    )
      continue
    const policy = mode(row)
    if (policy !== 'Auto' && policy !== 'Always High') continue
    const key = JSON.stringify([row.repository, row.specKit, row.check, !!row.pr])
    const group = groups.get(key) ?? { auto: [], high: [] }
    if (policy === 'Auto') group.auto.push(row)
    else group.high.push(row)
    groups.set(key, group)
  }
  return [...groups.values()]
    .filter((g) => g.auto.length >= 3 && g.high.length >= 3)
    .sort((a, b) => b.auto.length + b.high.length - a.auto.length - a.high.length)[0]
}

export type Focus = {
  role?: AgentRole
  part?: keyof NonNullable<ReturnType<typeof elapsedParts>>
  repair?: boolean
}
export function focusedValues(row: Row, focus?: Focus) {
  const ms = focus?.part ? (elapsedParts(row)?.[focus.part] ?? null) : work(row, focus?.role)
  const tokens = usage([row], focus?.role, focus?.repair)
  return { ms, tokens }
}
export type Insight = {
  evidence?: string
  focus?: Focus
  title: string
  description: string
  action: string
  matches: Row[]
}
export function insights(rows: Row[]) {
  const items: Insight[] = []
  const pending = rows.filter(
    (r) => r.stage === 'review' || r.stage === 'specReview' || r.timing?.waitingSince != null,
  )
  const times = rows.flatMap((r) => {
    const parts = elapsedParts(r)
    return parts ? [parts] : []
  })
  const wait = ratio(sum(times.map((t) => t.approval)), sum(times.map((t) => t.total)))
  if (pending.length) {
    const intake = pending.some((r) => r.stage === 'specReview')
    const review = pending.some((r) => r.stage === 'review')
    items.push({
      title:
        intake && review
          ? 'Intake and Review need your decision'
          : intake
            ? 'Intake needs your decision'
            : review
              ? 'Review needs your decision'
              : 'Work is waiting for input',
      description: 'Open the conversation to review the work or request changes.',
      evidence: pending.length + (pending.length === 1 ? ' session' : ' sessions'),
      action: 'Review pending work',
      matches: pending,
    })
  }
  const execution = executionMetrics(rows)
  const slowCheck = execution.breakdown[0]
  if (slowCheck?.work) {
    const setup = slowCheck.setup >= slowCheck.work / 3
    items.push({
      title: slowCheck.name + ' took the most verification time',
      description: setup
        ? 'Setup took at least a third of this work. Check dependency preparation before tuning the command.'
        : 'Inspect the command output in Testing for slow steps and repeated failures.',
      action: 'Inspect verification',
      evidence: duration(slowCheck.work) + ' total · ' + duration(slowCheck.setup) + ' setup',
      matches: slowCheck.rows,
      focus: { role: 'testing' },
    })
  }
  const ranked = bottlenecks(rows)
  const slow = ranked[0]
  if (slow?.time && ranked[1]?.time)
    items.push({
      focus: { role: slow.role },
      title: slow.name + ' accounts for the most stage time',
      description: slow.retryMs
        ? 'Inspect repeat attempts in the longest sessions.'
        : 'Compare the longest sessions to find what slowed them down.',
      evidence: slow.share + '% · ' + duration(slow.avg) + ' avg.',
      action: 'See slowest sessions',
      matches: [...slow.measured].sort((a, b) => work(b, slow.role)! - work(a, slow.role)!),
    })
  const total = usage(rows).value
  const largest = roles
    .map((role, i) => ({ role, name: stages[i].name, amount: usage(rows, role).value ?? 0 }))
    .sort((a, b) => b.amount - a.amount)[0]
  if (total && largest.amount) {
    const repeated = usage(rows, largest.role, true)
    items.push({
      focus: { role: largest.role },
      title: largest.name + ' used the most tokens',
      description: repeated.value
        ? 'Check which sessions needed costly retries.'
        : 'Inspect the most expensive sessions for unnecessary context.',
      evidence: compact(largest.amount) + ' · ' + ratio(largest.amount, total) + '%',
      action: 'Inspect usage',
      matches: rows
        .filter((r) => usage([r], largest.role).value)
        .sort((a, b) => usage([b], largest.role).value! - usage([a], largest.role).value!),
    })
  }
  const pair = matchedPolicies(rows)
  if (pair) {
    const avg = (rs: Row[]) => mean(rs.map((r) => usage([r]).complete))!
    const high = avg(pair.high)
    const diff = avg(pair.auto) - high
    const pass = (rs: Row[]) => fraction(rs.map(firstPass)).percent!
    const quality = pass(pair.auto) - pass(pair.high)
    if (high)
      items.push({
        title:
          diff === 0
            ? 'Auto and Always High used the same tokens per delivery'
            : 'Auto averaged ' + (diff < 0 ? 'fewer' : 'more') + ' tokens per delivery than Always High',
        description:
          (quality === 0
            ? 'First-pass rates matched.'
            : 'Auto had a ' + (quality > 0 ? 'higher' : 'lower') + ' first-pass rate.') +
          ' Compare similar deliveries before changing the default.',
        evidence: compact(avg(pair.auto)) + ' vs ' + compact(high) + ' tokens',
        action: 'Compare deliveries',
        matches: [...pair.auto, ...pair.high],
      })
  }
  if (wait != null && wait > 0)
    items.push({
      focus: { part: 'approval' },
      title:
        wait > 50
          ? 'Waiting for decisions took most of the delivery time'
          : 'Deliveries paused for human decisions',
      description: 'Review the longest waits to see where a handoff could be faster.',
      evidence: wait + '% · ' + duration(mean(times.map((t) => t.approval))) + ' avg.',
      action: 'Inspect waits',
      matches: rows
        .filter((r) => elapsedParts(r)?.approval)
        .sort((a, b) => b.timing!.waitMs - a.timing!.waitMs),
    })
  const fixes = rows.flatMap((r) => r.repairs)
  if (fixes.length) {
    const tests = fixes.filter((f) => f === 'checking').length
    const source = tests >= fixes.length / 2 ? 'checking' : 'verifying'
    items.push({
      title:
        tests * 2 === fixes.length
          ? 'Testing and Review triggered repairs equally'
          : (source === 'checking' ? 'Testing' : 'Review') + ' triggered most repairs',
      description: 'Check the first failed attempt for patterns before starting similar work.',
      evidence: tests + ' in Testing · ' + (fixes.length - tests) + ' in Review',
      action: 'Inspect repairs',
      matches: rows.filter((r) =>
        tests * 2 === fixes.length ? r.repairs.length > 0 : r.repairs.includes(source),
      ),
    })
  }
  const failed = rows.filter((r) => r.stage === 'failed')
  if (failed.length)
    items.push({
      title: 'Failed work needs attention',
      description: 'Check the last recorded activity before retrying.',
      evidence: failed.length + (failed.length === 1 ? ' session' : ' sessions'),
      action: 'See failures',
      matches: failed,
    })
  if (total == null)
    items.push({
      title: 'Token comparison unavailable',
      description: 'These sessions have no measured model tokens. Open Activity to check what was recorded.',
      action: 'Check sessions',
      matches: rows,
    })
  return items
}
