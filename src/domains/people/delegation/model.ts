import type { RecordItem } from '../../../workspace.ts'
import { active } from '../../delivery/policy.ts'

export const executions = ['Human-led', 'AI-assisted', 'Agent-led'] as const
export const levels = ['Approval required', 'Review required', 'Independent'] as const
export const signals = [
  'Needs my input',
  'Ready for more',
  'Ready to delegate',
  'Consider automation',
] as const
export function nextSteps(owner?: string) {
  return signals.filter((s) => s !== (owner ? 'Ready to delegate' : 'Ready for more'))
}
export function validateDelegation(item: RecordItem, items: RecordItem[]) {
  if (!item.execution || !executions.includes(item.execution)) throw Error('Choose how the work is done.')
  if (item.owner) {
    if (!items.some((p) => p.kind === 'person' && p.id === item.owner)) throw Error('Choose a team member.')
    if (!item.autonomy || item.autonomy === 'Retained' || !levels.includes(item.autonomy))
      throw Error('Choose an autonomy level.')
  } else if (item.autonomy !== 'Retained') throw Error('Choose a team member or retain ownership.')
  if (item.nextStep && !nextSteps(item.owner).includes(item.nextStep))
    throw Error('Choose a matching next step.')
  if (
    item.sourceId &&
    !items.some((r) => r.id === item.sourceId && (r.kind === 'issue' || r.kind === 'commitment'))
  )
    throw Error('Link a task or commitment.')
}

export const tabs = ['Active', 'Review due', 'Retained', 'Needs me', 'Opportunities', 'Closed'] as const
export function tracker(items: RecordItem[], today: string, query = '', owner = '', execution = '') {
  const index = new Map(items.map((r) => [r.id, r]))
  const search = query.toLowerCase().trim()
  const all = items.filter((r) => r.kind === 'delegation')
  const rows = all
    .map((item) => ({
      item,
      person: item.owner ? index.get(item.owner) : undefined,
      project: index.get(item.projectId),
      work: item.sourceId ? index.get(item.sourceId) : undefined,
      due: !!item.target && item.target <= today,
    }))
    .filter(
      ({ item, person, project, work }) =>
        (!owner || item.owner === owner) &&
        (!execution || item.execution === execution) &&
        (!search ||
          [
            item.title,
            item.autonomy,
            item.execution,
            item.nextStep,
            person?.title,
            project?.title,
            work?.title,
          ].some((v) => v?.toLowerCase().includes(search))),
    )
    .sort(
      (a, b) =>
        (a.item.target || '9999').localeCompare(b.item.target || '9999') ||
        a.item.title.localeCompare(b.item.title),
    )
  const open = rows.filter((r) => active(r.item))
  return {
    total: all.length,
    views: {
      Active: open,
      'Review due': open.filter((r) => r.due),
      Retained: open.filter((r) => !r.item.owner),
      'Needs me': open.filter((r) => r.item.nextStep === 'Needs my input'),
      Opportunities: open.filter((r) => r.item.nextStep && r.item.nextStep !== 'Needs my input'),
      Closed: rows.filter((r) => !active(r.item)).sort((a, b) => b.item.updated - a.item.updated),
    },
  }
}
export type Responsibility = ReturnType<typeof tracker>['views']['Active'][number]
export type Review = {
  outcome: 'Follow up' | 'Complete' | 'Reopen'
  target: string
  note: string
  nextStep?: RecordItem['nextStep']
}
export function reviewed(item: RecordItem, review: Review, today: string, at: number, owner: string) {
  const done = review.outcome === 'Complete'
  if (!done && review.target <= today) throw Error('Schedule the next review after today.')
  const target = done ? '' : review.target
  const nextStep = done ? undefined : review.nextStep
  const body =
    [today, review.outcome, owner, item.autonomy, item.execution, nextStep, target && 'Next review ' + target]
      .filter(Boolean)
      .join(' · ') + (review.note.trim() ? '\n' + review.note.trim() : '')
  const comments = [...(item.comments ?? []), { id: crypto.randomUUID(), at, body }]
  return {
    ...item,
    target,
    nextStep,
    comments,
    status: done ? ('Completed' as const) : ('In Progress' as const),
  }
}
