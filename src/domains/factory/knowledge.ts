import { lessonHref, lessonSummary, type FactoryLesson, type LessonUse } from './lesson.ts'
import { date, type FactoryTurn, type Run, type Visit } from './model.ts'

type RecordSource = {
  kind: string
  id: string
  title: string
  status?: string
  rationale?: string
  dependencies?: string[]
  environment?: string
  at?: number
  severity?: string
  outcome?: string
  resolvedAt?: number
  revision?: string
  serviceId?: string
  causedBy?: string
  fixes?: string
}
type Source =
  | (FactoryLesson & { title: string })
  | RecordSource
  | { claim: string; from: string; relation: string; to: string }
  | { finding: string; count: number }
  | {
      session: string
      ticket: string
      title: string
      commit?: string
      declarations: { name: string; change: string }[]
    }

export type Briefing = {
  at: number
  revision: number | null
  turns: number[]
  unavailable: number
  sources: { source: Source; outcome?: LessonUse['outcome']; uses: { turn: number; action: string }[] }[]
}

const graph = (id: string) => '#/knowledge?node=' + encodeURIComponent(id)
export function sourceDetails(source: Source) {
  if ('claim' in source)
    return {
      kind: 'Reviewed link',
      title: [source.from, source.relation, source.to].join(' '),
      href: graph('evidence:' + source.claim),
      detail: '',
    }
  if ('lesson' in source)
    return {
      kind: 'Factory lesson',
      title: source.title,
      href: lessonHref(source.session),
      detail: lessonSummary(source),
    }
  if ('session' in source)
    return {
      kind: 'Prior local solution',
      title: source.title,
      href: '#/factory?run=' + encodeURIComponent(source.session),
      detail: [source.commit?.slice(0, 10), ...source.declarations.map((d) => d.change + ' ' + d.name)]
        .filter(Boolean)
        .join(' · '),
    }
  if ('finding' in source)
    return {
      kind: 'Repair history',
      title: source.finding,
      detail: source.count + (source.count === 1 ? ' previous repair' : ' previous repairs'),
    }
  return {
    kind: source.kind.charAt(0).toUpperCase() + source.kind.slice(1),
    title: source.title || source.id,
    href: graph(source.id),
    detail: [
      source.rationale,
      source.dependencies?.length && 'Depends on ' + source.dependencies.join(', '),
      source.environment,
      source.severity,
      source.outcome || source.status,
      source.at && date(source.at),
      source.resolvedAt && 'Resolved ' + date(source.resolvedAt),
      source.revision?.slice(0, 10),
      source.serviceId && 'Service ' + source.serviceId,
      source.causedBy && 'Caused by ' + source.causedBy,
      source.fixes && 'Fixes ' + source.fixes,
    ]
      .filter(Boolean)
      .join(' · '),
  }
}

export function turnLabel(run: Run, index: number) {
  const turn = run.turns?.[index]
  if (!turn) return 'Turn ' + (index + 1)
  return reportLabel(turn)
}

export function reportLabel(turn: Pick<FactoryTurn, 'role' | 'testPlan' | 'attempt'>) {
  const stage = turn.testPlan ? 'Test plan' : turn.role[0].toUpperCase() + turn.role.slice(1)
  return turn.attempt ? stage + ' · Repair ' + turn.attempt : stage
}

// A visit can span successive spec revisions or both test planning and verification.
// Show its most recent briefing first while preserving access to all other jobs.
export function briefingForVisit(history: Briefing[], visit: Visit) {
  const { run, stage, attempt } = visit
  for (let i = history.length - 1; i >= 0; i--) {
    if (
      history[i].turns.some((index) => {
        const turn = run.turns?.[index]
        return turn?.role === stage.name.toLowerCase() && turn.attempt === attempt
      })
    )
      return history[i]
  }
  return history.at(-1)!
}
