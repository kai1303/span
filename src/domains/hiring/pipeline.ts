import { processLayout, type ProcessPath } from '../../design-system/home/processFlow.ts'
import { active, current, interviewPlan, type Candidate, type Position } from './model.ts'
import { stale } from './screening.ts'

export function cvStatus(r: Candidate, job?: Position) {
  const review = r.candidate.screening
  if (!job) return 'No role'
  if (!review) return 'Awaiting CV'
  if (stale(review, job)) return 'Check rules'
  if (review.findings.some((f) => f.reviewer?.decision === 'Follow up')) return 'Follow up'
  if (review.findings.every((f) => f.reviewer?.decision === 'Confirmed')) return 'Reviewed'
  return 'Needs review'
}
export function hiringFlow(rows: Candidate[], jobs: Position[], position?: Position) {
  const byId = new Map(jobs.map((j) => [j.id, j]))
  const order = interviewPlan(position).map((v) => v.round)
  const stages = ['Source', 'CV screening', ...order, 'Offer', 'Hired']
  const colors = ['#b79ef6', '#a599ff', '#8baafd', '#6bbdec', '#62c9cc', '#66c9b2', '#83d2a4', '#92da97']
  const paths = rows.map((r): ProcessPath => {
    const { trail, source, positionId, screening } = r.candidate
    const last = current(r).stage
    const state = active(r) || last === 'Hired' ? last : trail.at(-2)!.stage
    const visited = new Set(trail.map((t) => t.stage))
    // Project current progress onto the position's configured order. Never infer an unrecorded visit.
    const steps = stages
      .slice(1, stages.indexOf(state) + 1)
      .filter((name) => visited.has(name as typeof last))
    if (screening && !steps.includes('CV screening')) steps.unshift('CV screening')
    let stop: ProcessPath['stop']
    if (active(r)) {
      const label =
        state === 'Sourced' && !screening
          ? 'Sourced'
          : state === 'CV screening' || state === 'Sourced'
            ? cvStatus(r, byId.get(positionId))
            : state === 'Offer'
              ? 'Offer out'
              : 'In stage'
      stop = { label, color: '#a2afff' }
    } else if (last !== 'Hired')
      stop = {
        label: last === 'Offer declined' ? 'Declined' : last,
        color: last === 'Rejected' ? '#ec9294' : '#e9b373',
      }
    return { id: r.id, source, steps, stop }
  })
  return processLayout(
    stages.map((label, i) => ({ label, color: colors[i] })),
    paths,
  )
}
