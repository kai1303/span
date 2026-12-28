import { offerSummary } from './offers.ts'
import {
  current,
  activeRounds,
  interviewPlan,
  outcomes,
  rounds,
  type Candidate,
  type Position,
  type Stage,
} from './model.ts'

export const boards = ['Active', 'By round', 'Closed'] as const
export type Board = (typeof boards)[number]
export const inRound = (stage: Stage): stage is (typeof rounds)[number] =>
  rounds.some((name) => name === stage)
export function roundHint(scope: Position[]) {
  if (!scope.length) return 'Create a position to set up interviews'
  const counts = scope.map((p) => activeRounds(p).length)
  const min = Math.min(...counts),
    max = Math.max(...counts)
  return (
    (min === max ? String(min) : min + '–' + max) +
    (max === 1 ? ' round' : ' rounds') +
    (scope.length === 1 ? ' for ' + scope[0].title : ' per position')
  )
}
export function lanes(view: Board, rows: Candidate[], job?: Position) {
  const labels =
    view === 'By round'
      ? interviewPlan(job)
          .filter((t) => !t.disabled || rows.some((r) => current(r).stage === t.round))
          .map((t) => t.round)
      : view === 'Closed'
        ? outcomes
        : (['Sourced', 'CV screening', 'Interviews', 'Offer'] as const)
  return labels.map((label) => ({
    label,
    rows: rows
      .filter((r) => {
        const stage = current(r).stage
        return label === 'Interviews' ? inRound(stage) : stage === label
      })
      .sort((a, b) => current(a).day.localeCompare(current(b).day) || a.title.localeCompare(b.title)),
  }))
}
export function boardTarget(label: Stage | 'Interviews', job?: Position) {
  if (label === 'Offer' && !job) throw Error('Choose a position in Profile before making an offer.')
  if (label === 'Interviews') return activeRounds(job)[0].round
  if (interviewPlan(job).some((t) => t.round === label && t.disabled))
    throw Error(label + ' is skipped for this position. Restore the round before moving a candidate into it.')
  return label
}
function stageOrder(r: Candidate, job?: Position): Stage[] {
  return [
    'Sourced',
    'CV screening',
    ...interviewPlan(job)
      .filter((t) => !t.disabled || current(r).stage === t.round)
      .map((t) => t.round),
    'Offer',
  ]
}
export function moveOptions(r: Candidate, job?: Position) {
  const hasOffer = current(r).stage === 'Offer' && offerSummary(r.candidate).canDecide
  return [
    ...stageOrder(r, job),
    ...outcomes.filter((s) => hasOffer || (s !== 'Hired' && s !== 'Offer declined')),
  ]
}
export function nextStage(r: Candidate, job?: Position) {
  const order = stageOrder(r, job)
  const i = order.indexOf(current(r).stage)
  return i < 0 ? undefined : order[i + 1]
}
