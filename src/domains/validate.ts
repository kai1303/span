import { validateHiring } from './hiring/model.ts'
import type { RecordItem } from '../workspace.ts'
import { validate as operations } from './operations/domain.ts'
import { validate as people } from './people/domain.ts'
import { validate as delivery } from './delivery/domain.ts'
import { validate as stakeholders } from './stakeholders/domain.ts'
import { validate as strategy } from './strategy/domain.ts'
import { validate as insights } from './insights/domain.ts'
export function validate(item: RecordItem, items: RecordItem[]) {
  validateHiring(item)
  const has = (id: string, kinds?: string[]) =>
    items.some((r) => r.id === id && (!kinds || kinds.includes(r.kind)))
  if (item.owner && !has(item.owner, ['person', 'stakeholder'])) throw Error('Select an existing owner.')
  if (item.people?.some((p) => !has(p, ['person', 'stakeholder'])))
    throw Error('A selected participant no longer exists.')
  if (item.projectId && (item.kind === 'project' || !has(item.projectId, ['project'])))
    throw Error('Choose a valid project.')
  if (item.objectiveId && (item.kind === 'objective' || !has(item.objectiveId, ['objective'])))
    throw Error('Choose a valid objective.')
  if (item.sourceId && (!has(item.sourceId) || item.sourceId === item.id))
    throw Error('Choose a valid related record.')
  if (!!item.focusDate !== !!item.focusTime) throw Error('Focus time needs both a date and a time.')
  if (
    item.focusDate &&
    items.some((r) => r.kind === 'issue' && r.id !== item.id && r.focusDate === item.focusDate)
  )
    throw Error('A focus block is already reserved on this date.')
  for (const rule of [people, delivery, stakeholders, strategy, insights, operations]) rule(item, items)
}
