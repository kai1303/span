import { active, current, type Candidate, type Position, type Stage } from './model.ts'
import { screeningSummary, stale } from './screening.ts'
import { candidateTimeline } from './queries.ts'
import { interviewSummary } from './interviewReview.ts'

type Event = ReturnType<typeof candidateTimeline>[number]
type Group = ReturnType<typeof interviewSummary>['groups'][number]
export type Step = {
  stage: Stage
  group?: Group
  visits: Extract<Event, { kind: 'stage' }>[]
  notes: Extract<Event, { kind: 'contact' }>[]
  day?: string
  complete: boolean
  planned: boolean
  skipped: boolean
}

export function stageLabel(stage: Stage) {
  return stage === 'Screening' || stage === 'Technical' ? stage + ' interview' : stage
}

export function candidateSteps(row: Candidate, position: Position | undefined, today: string, now: Date) {
  const summary = interviewSummary(row, position, now)
  const stage = current(row).stage
  const order: Stage[] = ['Sourced', 'CV screening', ...summary.groups.map((g) => g.setting.round), 'Offer']
  const closed = !active(row)
  if (closed) order.push(stage)
  const currentIndex = order.indexOf(stage)
  const events = candidateTimeline(row, today)
  const history = events.filter((e) => e.kind === 'stage')
  const contacts = events
    .filter((e) => e.kind === 'contact')
    .map((note) => ({
      note,
      // On a shared date use the last transition. Older imported notes belong with sourcing.
      stage: history.find((v) => v.day <= note.day)?.stage ?? 'Sourced',
    }))
  const report = row.candidate.screening
  const review = report && !stale(report, position) ? screeningSummary(report) : undefined
  const steps: Step[] = []
  for (const [index, name] of order.entries()) {
    const visits = history.filter((v) => v.stage === name)
    const group = summary.groups.find((g) => g.setting.round === name)
    const notes = contacts.filter((c) => c.stage === name).map((c) => c.note)
    const day =
      visits[0]?.day ??
      (name === 'CV screening'
        ? row.candidate.screening?.day
        : (group?.featured?.interview.day ?? group?.entries.at(-1)?.interview.day))
    if (closed && !day && !notes.length) continue
    const planned = index > currentIndex && !visits.length && !group?.complete
    const skipped = index < currentIndex && !day
    const reviewed =
      name === 'CV screening' ? !!review && review.reviewed === review.total : (group?.complete ?? true)
    steps.push({
      stage: name,
      group,
      visits,
      notes,
      day,
      complete: name !== stage && !planned && !skipped && reviewed,
      planned,
      skipped,
    })
  }
  return { steps, summary }
}
