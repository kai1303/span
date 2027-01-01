import { roles, type SessionMetric, type VisitMetric } from './metrics.ts'
import type { AgentRole } from './model.ts'

const issues = {
  input: 'Input requested',
  startup: 'Codex startup failed',
  remote: 'Worker interrupted',
  browserPlan: 'Invalid browser steps',
  interrupted: 'Conversation interrupted',
}
const checkLabels: Record<string, string> = {
  git: 'Git',
  integrity: 'Integrity',
  npm: 'npm',
  node: 'Node',
  design: 'Design',
  typecheck: 'TypeScript',
  build: 'Build',
  cargo: 'Cargo',
  backend: 'Backend',
  browser: 'Browser recording',
  latency: 'Latency',
}

export function issueLabel(issue: VisitMetric['issue']): string | undefined {
  if (!issue) return
  if (typeof issue === 'string') return issues[issue]
  const status = (['failed', 'blocked', 'timeout', 'cancelled'] as const).find((k) => issue[k])
  if (status)
    return (checkLabels[issue[status]!] ?? 'Check') + ' ' + (status === 'timeout' ? 'timed out' : status)
}

function reason(row: SessionMetric, from: VisitMetric, to: VisitMetric) {
  const issue = issueLabel(from.issue)
  if (to.implementationVisit != null) {
    const action = issue ?? (to.role === 'coding' ? 'Repair' : 'Run checks')
    return 'Same turn · ' + action
  }
  if (issue) return issue
  const repair = row.repairs[from.attempt]
  if (to.role === 'coding' && to.attempt > from.attempt) {
    if (from.role === 'review' && repair === 'verifying') return 'Review requested changes'
    if (from.role === 'testing' && repair === 'checking') return 'Testing requested changes'
  }
  if (from.recording === false) return 'Recording did not pass'
  if (from.passed === false) return 'Did not pass'
  if (to.followUp) return 'Follow-up requested'
  if (from.role === to.role) return 'Reason unavailable'
  if (from.role === 'coding' && to.role === 'testing') return 'Verify changes'
  if (from.role === 'testing' && to.role === 'review' && from.passed === true) return 'Checks passed'
  if (from.role === 'intake' && to.role === 'coding') return 'Start implementation'
  if (from.role === 'review' && to.role === 'delivery' && from.passed === true) return 'Review passed'
  return 'Reason unavailable'
}

const measured = (v: number | null | undefined): v is number => v != null && Number.isSafeInteger(v) && v >= 0
type Edge = {
  from: AgentRole
  to: AgentRole
  count: number
  gap: number
  measured: number
  reasons: Map<string, number>
  sessions: Set<SessionMetric>
}

// Visit order is the saved conversation order. Never connect across sessions.
// Keep gaps separate from stage work. They can include human decisions.
export function stageFlow(rows: SessionMetric[]) {
  const edges = new Map<string, Edge>()
  const stages = roles.map((role) => ({
    role,
    visits: 0,
    turns: 0,
    automatic: 0,
    ms: 0,
    measured: 0,
    unattributed: 0,
  }))
  let handoffs = 0,
    repeats = 0,
    returns = 0
  for (const row of rows) {
    const linked = new Set<number>()
    for (const receipt of row.usage) {
      const i = receipt.visit
      if (i == null || row.turns[i]?.role !== receipt.role) continue
      const stage = stages[roles.indexOf(receipt.role)]
      if (stage) {
        stage.turns++
        linked.add(i)
      }
    }
    for (let i = 0; i < row.turns.length; i++) {
      const to = row.turns[i]
      const stage = stages[roles.indexOf(to.role)]
      if (!stage) continue
      stage.visits++
      if (to.automated) stage.automatic++
      else if (to.implementationVisit == null && !linked.has(i)) stage.unattributed++
      if (measured(to.elapsedMs)) {
        stage.ms += to.elapsedMs
        stage.measured++
      }
      const from = row.turns[i - 1]
      if (!from || !roles.includes(from.role)) continue
      if (from.role === to.role) repeats++
      else {
        if (to.implementationVisit == null) handoffs++
        if (roles.indexOf(from.role) > roles.indexOf(to.role)) returns++
      }
      const key = from.role + '-' + to.role
      const edge: Edge = edges.get(key) ?? {
        from: from.role,
        to: to.role,
        count: 0,
        gap: 0,
        measured: 0,
        reasons: new Map(),
        sessions: new Set(),
      }
      edge.count++
      edge.sessions.add(row)
      if (measured(from.started) && measured(from.elapsedMs) && measured(to.started)) {
        const gap = to.started - from.started - from.elapsedMs
        if (gap >= 0) {
          edge.gap += gap
          edge.measured++
        }
      }
      const why = reason(row, from, to)
      edge.reasons.set(why, (edge.reasons.get(why) ?? 0) + 1)
      edges.set(key, edge)
    }
  }
  return { stages, handoffs, repeats, returns, edges: [...edges.values()].sort((a, b) => b.count - a.count) }
}

// Results belong to one candidate. Older passes cannot qualify a new revision.
export function deliverySignals(row: SessionMetric) {
  let test: VisitMetric | undefined, review: VisitMetric | undefined
  for (const t of row.turns) {
    if (t.discussion || t.testPlan || t.attempt !== row.repairs.length) continue
    if (t.role === 'coding' || t.role === 'testing') {
      test = t.role === 'testing' ? t : undefined
      review = undefined
    }
    if (t.role === 'review') review = t
  }
  const tested = test?.elapsedMs != null && test.passed === true
  const reviewed = review?.elapsedMs != null && review.passed === true
  const delivered = row.stage === 'approved'
  const pr = delivered && measured(row.pr) && row.pr > 0
  return {
    tested,
    recording: test?.elapsedMs != null ? (test.recording ?? null) : null,
    reviewed,
    verified: tested && reviewed && test?.recording !== false,
    delivered,
    pr,
    blocked:
      issueLabel(review?.issue) ??
      (review?.passed === false ? 'Review did not pass' : issueLabel(test?.issue)),
  }
}

// Stop at the saved decision point so later time waiting for approval does
// not inflate the run. Parallel visits contribute only once to elapsed work.
export function sessionClock(row: SessionMetric) {
  const end = row.timing?.settled ?? row.deliveredAt
  if (!measured(end) || !measured(row.created) || end < row.created || !row.turns.length) return
  let cursor = row.created,
    outside = 0
  for (const v of [...row.turns].sort((a, b) => (a.started ?? 0) - (b.started ?? 0))) {
    if (
      !measured(v.started) ||
      !measured(v.elapsedMs) ||
      v.started < row.created ||
      v.started + v.elapsedMs > end
    )
      return
    outside += Math.max(0, v.started - cursor)
    cursor = Math.max(cursor, v.started + v.elapsedMs)
  }
  outside += end - cursor
  return { elapsed: end - row.created, outside, active: end - row.created - outside }
}
