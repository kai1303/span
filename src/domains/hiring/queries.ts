import type { RecordItem } from '../../workspace.ts'
import { active, current, pipeline, sources, type Candidate, type Interview, type Position } from './model.ts'
import { sankeyLayout, type RibbonPath } from '../../design-system/home/sankey.ts'

export function needsFollowUp(row: Candidate, today: string) {
  return active(row) && !!row.candidate.followUp && row.candidate.followUp <= today
}

export function hiringCounts(records: RecordItem[], today: string) {
  const candidates = records.filter((r): r is Candidate => r.kind === 'candidate' && !!r.candidate)
  return {
    active: candidates.filter(active).length,
    due: candidates.filter((row) => needsFollowUp(row, today)).length,
  }
}

export const days = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 86400000)
export function end(i: Interview) {
  return new Date(i.day + 'T' + i.time).getTime() + i.minutes * 60_000
}
export function schedule(candidates: Candidate[], now: Date) {
  return candidates
    .flatMap((person) =>
      person.candidate.interviews.map((interview, index) => {
        const finish = end(interview)
        const status = interview.canceled
          ? 'Canceled'
          : interview.review
            ? 'Reviewed'
            : finish <= now.getTime()
              ? 'Feedback due'
              : 'Upcoming'
        return { person, index, interview, status, finish }
      }),
    )
    .sort((a, b) => a.finish - a.interview.minutes * 60000 - (b.finish - b.interview.minutes * 60000))
}
export type Session = ReturnType<typeof schedule>[number]
export function capacity(p: Position, rows: Candidate[]) {
  const applicants = rows.filter((r) => r.candidate.positionId === p.id)
  const hired = applicants.filter((r) => current(r).stage === 'Hired').length
  const remaining = p.position.seats - hired
  return {
    hired,
    remaining,
    active: applicants.filter(active).length,
    available: p.position.state === 'Open' && remaining > 0,
  }
}
export function flow(rows: Candidate[]) {
  return sankeyLayout(
    rows.map((r): RibbonPath => {
      const outcome = active(r) ? 'In progress' : current(r).stage
      const last = active(r) ? current(r) : r.candidate.trail.at(-2)!
      const source = r.candidate.source
      return {
        id: r.id,
        steps: [
          { id: source, label: source },
          { id: last.stage, label: last.stage, order: pipeline.findIndex((s) => s === last.stage) },
          {
            id: outcome,
            label: outcome,
            color: outcome === 'Hired' ? '#65c2ad' : outcome === 'In progress' ? '#969aff' : '#e6ac68',
          },
        ],
      }
    }),
  )
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
export function insights(rows: Candidate[], sessions: Session[]) {
  const hires = rows.filter((r) => current(r).stage === 'Hired')
  const decisions = rows.filter((r) => ['Hired', 'Offer declined'].includes(current(r).stage))
  const completed = sessions.filter((s) => s.status === 'Feedback due' || s.status === 'Reviewed')
  const workload = new Map<string, number>()
  for (const { interview: i } of completed)
    workload.set(i.interviewer, (workload.get(i.interviewer) ?? 0) + i.minutes)
  return {
    time: mean(hires.map((r) => days(r.candidate.trail[0].day, current(r).day))),
    acceptance: decisions.length ? (100 * hires.length) / decisions.length : null,
    feedback: mean(
      completed.flatMap(({ interview: i, finish }) =>
        i.review && i.review.at >= finish ? [(i.review.at - finish) / 3600000] : [],
      ),
    ),
    hours: completed.reduce((n, s) => n + s.interview.minutes, 0) / 60,
    workload: [...workload].sort((a, b) => b[1] - a[1]),
    sources: sources
      .map((source) => ({
        source,
        count: rows.filter((r) => r.candidate.source === source).length,
        hires: hires.filter((r) => r.candidate.source === source).length,
      }))
      .filter((s) => s.count),
    funnel: pipeline.map((stage) => ({
      stage,
      reached: rows.filter(
        (r) =>
          (stage === 'CV screening' && r.candidate.screening) ||
          r.candidate.trail.some((t) => t.stage === stage),
      ).length,
      here: rows.filter((r) => current(r).stage === stage).length,
      exits: rows.filter(
        (r) => !active(r) && current(r).stage !== 'Hired' && r.candidate.trail.at(-2)?.stage === stage,
      ).length,
    })),
  }
}

// Durations depend only on stage transitions. Keep source indices for editing sorted notes.
export function candidateTimeline(row: Candidate, today: string) {
  const { trail, outreach, reason } = row.candidate
  const stages = trail
    .map(({ stage, day }, index) => {
      const next = trail[index + 1]
      const closed = !next && !active(row)
      return {
        kind: 'stage' as const,
        index,
        day,
        stage,
        duration: closed ? undefined : days(day, next?.day ?? today),
        reason: closed ? reason || 'Offer accepted' : undefined,
      }
    })
    .reverse()
  const notes = outreach.map(({ day, note }, index) => ({ kind: 'contact' as const, index, day, note }))
  // Dates have no time of day. On ties show notes first, then the latest transition.
  return [...notes, ...stages].sort((a, b) => b.day.localeCompare(a.day))
}
