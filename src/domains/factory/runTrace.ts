import { visitState } from './compact.ts'
import { compactTesting } from './compactTesting.ts'
import { reviewOutdated } from './checkSummary.ts'
import { runSteps } from './progressModel.ts'
import { planningTests, visitActivity, runStatus, visitTurns, type Visit } from './model.ts'
import type { TraceStep, TraceVisit } from '../../design-system/RunTrace'

const stations = ['plan', 'write', 'test', 'read', 'sum'] as const

// One lane per session. Only the latest attempt at a stage drives its indicator.
// A parallel test plan is a visit, but does not mean verification has passed.
export function traceSteps(visits: Visit[]): TraceStep[] {
  const run = visits[0]?.run
  if (!run) return []
  const latest = new Map(visits.map((v) => [v.index, v]))
  return runSteps(run).map(({ name, state }, index) => {
    const station = stations[index]
    const visit = latest.get(index)
    if (!visit) return { name, station, state: 'upcoming' }
    if (visitActivity(visit) === 'working') return { name, station, state: 'working' }
    if (state === 'blocked' || state === 'outdated') return { name, station, state }
    if (visit.current && (run.stage === 'specReview' || run.stage === 'review' || planningTests(run)))
      return { name, station, state: 'waiting' }
    if (state === 'upcoming' && visit.current) return { name, station, state: 'current' }
    if (state === 'upcoming' && run.stage === 'review' && run.error && index === 4)
      return { name, station, state: 'blocked' }
    return { name, station, state }
  })
}

// The workshop's testing light belongs to the replayed attempt, even after a repair.
export function testResult(visit: Visit): 'pass' | 'fail' | 'pending' {
  if (visit.index !== 2) return 'pending'
  const { run, attempt } = visit
  const repair = run.repairs?.[attempt]
  if (repair?.from === 'checking') return 'fail'
  if (!repair && reviewOutdated(run)) return 'pending'
  const { evidence } = compactTesting(visit)
  if (!evidence?.summary || evidence.running || evidence.interrupted) return 'pending'
  if (evidence.summary.failed) return 'fail'
  return evidence.completed ? 'pass' : 'pending'
}

export function visitLabel(visit: Visit) {
  const { run, index, attempt } = visit
  if (index === 2 && attempt === (run.repairs?.length ?? 0) && reviewOutdated(run)) return 'Out of date'
  if (index === 4 && run.stage === 'review' && run.error) return 'Delivery failed'
  if (visit.current && index === 3) return runStatus(run)
  return visitState(visit) ?? 'Complete'
}

export function visitSummary(visit: Visit) {
  const { run, current, index, attempt } = visit
  const repair = run.repairs?.[attempt]
  if (current && run.error) return run.error
  if (!index) return run.specKit?.request.description || run.directDescription || run.title
  if (repair && index === (repair.from === 'checking' ? 2 : 3)) return repair.feedback
  if (index === 1 && !current) {
    const summary = repair ? repair.summary : run.summary
    if (summary) return summary
  }
  if (index === 2) {
    if (!repair && reviewOutdated(run))
      return 'Verification is out of date. Check the latest patch before approval.'
    const summary = compactTesting(visit).evidence?.summary
    if (summary) return summary.label
    if (planningTests(run) && current) return visit.status
  }
  if (index === 3 && current && reviewOutdated(run)) return runStatus(run)
  if (index === 4 && run.stage === 'review' && run.error) return run.error
  if (index === 4 && run.stage === 'approved' && run.branch) return run.branch
  if (current) return run.events.at(-1) || runStatus(run)
  return visitTurns(visit).length
    ? 'Open the stage to read the conversation.'
    : 'No conversation recorded for this stage.'
}

// Keep each recorded turn at its own offset. Waiting gaps and parallel work stay visible.
export function traceVisit(visit: Visit): TraceVisit {
  const { run, index, attempt } = visit
  const repair = run.repairs?.[attempt]
  const result = testResult(visit)
  const failed =
    result === 'fail' ||
    (index === 3 && repair?.from === 'verifying') ||
    (visit.current && run.stage === 'failed') ||
    (index === 4 && run.stage === 'review' && !!run.error)
  const running = visitActivity(visit) === 'working'
  return {
    id: visit.id,
    name: visit.stage.name + (attempt ? ' · Repair ' + attempt : ''),
    station: stations[index],
    state: failed ? 'Failed' : visitLabel(visit),
    output: visitSummary(visit),
    failed,
    running,
    result,
    segments: visitTurns(visit).flatMap(({ started, elapsedMs }) =>
      elapsedMs != null && elapsedMs >= 0 && Number.isFinite(started)
        ? [{ start: started, ms: elapsedMs }]
        : [],
    ),
  }
}
