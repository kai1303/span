import { checks, type FactoryTurn, type Run } from './model.ts'

export type LessonReport = Pick<FactoryTurn, 'role' | 'attempt' | 'testPlan'> & { action: string | null }
type Assessment = { result: 'helped' | 'didNotHelp'; reason: string; testLine: number }
type Outcome = Pick<Run, 'stage' | 'check'> & { repairs: number; assessment?: Assessment }
export type LessonUse = {
  ticket: string
  session: string
  reports: LessonReport[]
  outcome?: Outcome | null
}

// The server returns newest first. Multiple reports, repairs or repeat runs
// on one task must not multiply that task's contribution to the lesson.
export function lessonResult(uses: LessonUse[]) {
  const approved = uses.find((u) => u.outcome?.stage === 'approved')?.outcome
  if (approved)
    return approved.check !== 'patch' && approved.assessment ? approved.assessment.result : 'unclear'
  const latest = uses[0]?.outcome
  return latest && latest.stage !== 'failed' ? 'pending' : 'unclear'
}

function countResults(consumers: Map<string, LessonUse[]>) {
  const counts = { helped: 0, didNotHelp: 0, unclear: 0, pending: 0 }
  for (const uses of consumers.values()) counts[lessonResult(uses)]++
  return counts
}

export function lessonResults(consumers: Map<string, LessonUse[]>) {
  const counts = countResults(consumers)
  return [
    counts.helped + ' helped',
    counts.didNotHelp + ' didn’t help',
    counts.unclear + ' unclear',
    counts.pending && counts.pending + ' pending',
  ]
    .filter(Boolean)
    .join(' · ')
}

function helpRate(consumers: Map<string, LessonUse[]>) {
  const counts = countResults(consumers)
  const assessed = counts.helped + counts.didNotHelp
  return { ...counts, assessed, percent: assessed ? (counts.helped / assessed) * 100 : null }
}

// Use the full visible history on each side, including successes before the
// two negative assessments that triggered replacement. Only the backend
// decides when to restore the original.
export function compareLessons(before: Map<string, LessonUse[]>, after: Map<string, LessonUse[]>) {
  const original = helpRate(before)
  const replacement = helpRate(after)
  const enough = original.assessed >= 2 && replacement.assessed >= 2
  const change = enough ? replacement.percent! - original.percent! : null
  const trend = change === null ? 'waiting' : change === 0 ? 'same' : change > 0 ? 'higher' : 'lower'
  const points = change === null ? 0 : Math.abs(change)
  const magnitude = points < 0.1 ? '<0.1' : Number(points.toFixed(1))
  const summary =
    trend === 'waiting'
      ? 'Too early to compare'
      : trend === 'same'
        ? 'Same share of tasks helped'
        : `Replacement ${magnitude} percentage ${magnitude === 1 ? 'point' : 'points'} ${trend}`
  return { original, replacement, change, trend, summary }
}

type Sample = { sessions: string[]; helped: number }
export type LessonRollback = { original: string; replacement: string; before: Sample; after: Sample }
export type LessonComparison = ReturnType<typeof compareLessons> & { rollback?: LessonRollback }

// An approval after restoration may change the live counts. Keep the exact
// sample that caused the rollback, but only while every source remains visible.
function snapshot(consumers: Map<string, LessonUse[]>, sample: Sample) {
  const selected = new Map<string, LessonUse[]>()
  const remaining = new Set(sample.sessions)
  if (remaining.size !== sample.sessions.length) return
  for (const [ticket, uses] of consumers) {
    const match = uses.find((u) => remaining.has(u.session))
    if (!match) continue
    remaining.delete(match.session)
    selected.set(ticket, [match])
  }
  if (!remaining.size) return selected
}

export function rollbackComparison(
  rollback: LessonRollback,
  before: Map<string, LessonUse[]>,
  after: Map<string, LessonUse[]>,
): LessonComparison | undefined {
  const original = snapshot(before, rollback.before)
  const replacement = snapshot(after, rollback.after)
  if (!original || !replacement || rollback.before.sessions[0] !== rollback.replacement) return
  const misses = rollback.before.sessions.slice(0, 2)
  if ([...original.values()].some(([u]) => misses.includes(u.session) && lessonResult([u]) !== 'didNotHelp'))
    return
  const result = compareLessons(original, replacement)
  if (
    result.trend !== 'lower' ||
    result.original.assessed !== original.size ||
    result.replacement.assessed !== replacement.size ||
    result.original.helped !== rollback.before.helped ||
    result.replacement.helped !== rollback.after.helped
  )
    return
  return { ...result, rollback }
}

export function rollbackReason(rollback: LessonRollback, session: string) {
  const count = (sample: Sample) => sample.helped + ' of ' + sample.sessions.length
  const status = rollback.original === session ? 'Original restored' : 'Replacement rolled back'
  return (
    status +
    ' · The replacement helped ' +
    count(rollback.after) +
    ' tasks. The original helped ' +
    count(rollback.before) +
    '. Factory made the original eligible again and stopped suggesting the replacement.'
  )
}

export function useEvidence(outcome: LessonUse['outcome']) {
  if (!outcome) return { label: 'Unclear', detail: 'No assessment recorded.' }
  const { stage, check, repairs, assessment } = outcome
  if (stage === 'failed') return { label: 'Unclear', detail: 'The run failed. The cause is unknown.' }
  if (stage !== 'approved') return { label: 'Pending', detail: 'Waiting for approval.' }
  if (check === 'patch') return { label: 'Unclear', detail: 'Git patch check only. No tests ran.' }
  const evidence =
    checks[check] +
    ' passed' +
    (repairs ? ' after ' + repairs + (repairs === 1 ? ' repair' : ' repairs') : '')
  if (!assessment) return { label: 'Unclear', detail: evidence + '. No supported assessment.' }
  return {
    label: assessment.result === 'helped' ? 'Helped' : 'Didn’t help',
    reason: assessment.reason,
    detail: evidence + ' · Check log line ' + assessment.testLine,
  }
}

export type LessonDecision = { sessions: [string, string]; replacement?: string }

export function decisionReason(decision: LessonDecision) {
  return (
    'The last two tasks with clear results both reported that this lesson didn’t help. ' +
    (decision.replacement
      ? 'Factory now uses the correction tested by the latest task.'
      : 'The latest task supplied no verified replacement. Factory skips this lesson in future briefings.')
  )
}

export type FactoryLesson = {
  rollbacks?: LessonRollback[]
  decision?: LessonDecision
  uses?: LessonUse[]
  session: string
  ticket: string
  commit: string
  declarations: { name: string; change: string }[]
  lesson: {
    completedAt: number
    check: Run['check']
    observation?: string
    repairs: string[]
    passing: string[]
    gaps: string[]
  }
}

export const lessonKey = (session: string) => 'lesson:' + session
export const lessonId = (session: string) =>
  'source:' + JSON.stringify(['factory lesson', lessonKey(session)])
export const lessonHref = (session: string) => '#/knowledge?node=' + encodeURIComponent(lessonId(session))

// Keep the model's interpretation separate from observed local evidence.
export function lessonSummary({ lesson, commit, declarations, decision, rollbacks, session }: FactoryLesson) {
  const { observation, check, repairs, passing, gaps } = lesson
  return [
    decision && (decision.replacement ? 'Replaced' : 'Retired') + ' · ' + decisionReason(decision),
    !decision && rollbacks?.length ? rollbackReason(rollbacks.at(-1)!, session) : undefined,
    observation && 'Repository lesson · ' + observation,
    'Local commit ' +
      commit.slice(0, 10) +
      ' · ' +
      (check === 'patch' ? 'Git patch check only. No tests run by Factory.' : checks[check] + ' passed.'),
    declarations.map((d) => d.change + ' ' + d.name).join(' · '),
    repairs.length && 'Repair feedback · ' + repairs.join(', '),
    passing.length && 'Linked passing tests · ' + passing.join(', '),
    gaps.length && 'No passing test linked · ' + gaps.join(', '),
  ]
    .filter(Boolean)
    .join('\n')
}
