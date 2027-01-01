import {
  discussingVisit,
  reconnecting,
  visitActivity,
  visitTurns,
  type FactoryTurn,
  type Run,
  type Visit,
} from './model.ts'
import { codingChanges } from './codingChat.ts'
import { compactTesting } from './compactTesting.ts'
import { testingEvidence } from './checkSummary.ts'

// The graph represents visits. A visit may contain several turns, interleaved
// with other workers (parallel planning, reruns and requested edits).
export function taskTurns(visits: Visit[]) {
  const positions = new Map(visits[0]?.run.turns?.map((turn, i) => [turn, i]))
  let previous: Visit | undefined
  return visits
    .filter((v) => v.index !== 0)
    .flatMap((visit) => {
      const { run, index } = visit
      const turns = visitTurns(visit)
      const files = index === 1 ? codingChanges(visit) : []
      const testing = index === 2 ? compactTesting(visit) : undefined
      const report = turns.filter((t) => !t.discussion && !t.testPlan).at(-1)
      return turns.map((turn, i) => ({
        visit,
        turn,
        files: files[i],
        position: positions.get(turn)!,
        pending: turn.elapsedMs == null && (discussingVisit(visit) || visitActivity(visit) === 'working'),
        evidence: testing?.turn === turn ? testing.evidence : testingEvidence(run, turn),
        earlier: !!report && report !== turn && !turn.discussion && !turn.testPlan,
        delivery: index === 4 && turn === report && visit.current && run.stage === 'approved',
        progress: milestone(visit, turn, i === 0),
      }))
    })
    .sort((a, b) => a.turn.started - b.turn.started || a.position - b.position)
    .map((entry) => {
      // The parallel planner stays in history. A question or steering message
      // should never start a new stage in the middle of an active reply.
      const { turn, visit } = entry
      const changed = !turn.testPlan && !turn.discussion && visit !== previous
      const section = changed ? sectionLabel(visit, !previous) : undefined
      if (changed) previous = visit
      return { ...entry, section }
    })
}

export function sectionLabel(visit: Visit, first = false) {
  const approved = first && visit.index === 1 && !visit.attempt && visit.run.specKit?.approved
  return [visit.stage.name, approved && 'Tasks approved', visit.attempt && visit.caption]
    .filter(Boolean)
    .join(' · ')
}

function milestone({ run, attempt }: Visit, turn: FactoryTurn, first: boolean) {
  if (turn.discussion || turn.userMessage) return
  const repair = first && attempt ? run.repairs?.[attempt - 1] : undefined
  const complete = turn.elapsedMs != null
  if (complete && repair && turn.role === 'coding')
    return repair.from === 'checking'
      ? 'A check failed on the previous patch.'
      : 'Review requested changes to the previous patch.'
  if (complete) return
  if (!turn.testPlan && reconnecting(run)) return 'I’ll retry automatically when the connection returns.'
  if (turn.testPlan) return 'I’m preparing the test plan alongside the implementation.'
  switch (turn.role) {
    case 'coding':
      if (repair)
        return repair.from === 'checking'
          ? 'A check failed. I’m updating the patch before running the checks again.'
          : 'Review found a gap. I’m revising the patch and will check it again.'
      return first && run.specKit?.approved ? 'I’m starting the implementation.' : undefined
    case 'testing':
      return run.check === 'patch'
        ? 'I’m checking the patch for formatting errors.'
        : attempt
          ? 'I’m checking the revised patch.'
          : 'I’m running the selected checks.'
    case 'review':
      return run.specKit?.approved
        ? 'I’m comparing the checked patch with the approved requirements.'
        : 'I’m reviewing the checked patch.'
    case 'delivery':
      return 'I’m drafting release notes from the reviewed changes and test results.'
  }
}

// Unlike captions, the draft destination must not change when a later repair is appended.
export function replyTarget(visit: Visit) {
  return visit.stage.name + (visit.attempt ? ' · Repair ' + visit.attempt : '')
}

export function taskVisit(visits: Visit[], selected?: string) {
  const target = visits.find((v) => v.id === selected)
  // Parallel graph nodes lead to the same foreground conversation. After
  // implementation finishes, the planner may be the only worker left.
  if (visits[0]?.run.stage === 'coding' && (!target || target.current)) {
    const coding = visits.find((v) => v.current && v.index === 1)
    if (coding && visitActivity(coding) === 'working') return coding
    const planner = visits.find((v) => v.current && v.index === 2)
    if (planner && visitActivity(planner) === 'working') return planner
  }
  // Historical requests are scroll targets. Legacy runs without worker threads still support Intake questions.
  if (target && (target.index || target.current || !target.run.turns?.length)) return target
  return (
    visits.find(discussingVisit) ??
    visits.find((v) => v.current && visitActivity(v) === 'working') ??
    visits.find((v) => v.current)
  )
}
