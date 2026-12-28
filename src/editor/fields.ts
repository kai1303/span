import { Fields as Operations } from '../domains/operations/Fields'
import { Fields as People } from '../domains/people'
import { Fields as Stakeholders } from '../domains/stakeholders'
import { Fields as Delivery } from '../domains/delivery'
import { Fields as Strategy } from '../domains/strategy'
import { Fields as Insights } from '../domains/insights'
import { dateKey } from '../design-system/dates'
import type { Kind, RecordItem } from '../workspace'

export const domainFields: Partial<Record<Kind, typeof People>> = {
  service: Operations,
  deployment: Operations,
  incident: Operations,
  person: People,
  growth: People,
  delegation: People,
  stakeholder: Stakeholders,
  decision: Stakeholders,
  commitment: Stakeholders,
  project: Delivery,
  risk: Delivery,
  objective: Strategy,
  budget: Strategy,
  strategy: Strategy,
  metric: Insights,
  pulse: Insights,
}

export function initialDraft(initial: RecordItem): RecordItem {
  const item = { ...initial }
  if (item.kind === 'delegation') {
    item.execution ??= 'Human-led'
    item.autonomy ??= item.owner ? 'Review required' : 'Retained'
  }
  if (item.kind === 'meeting') {
    item.category ||= 'Meeting'
    item.time ||= '10:00'
  }
  if (item.kind === 'issue' || item.kind === 'meeting') item.minutes ??= 30
  if (['meeting', 'pulse', 'report'].includes(item.kind)) item.start ||= dateKey(new Date())
  if (item.kind === 'risk') {
    item.category ||= 'Risk'
    item.health ||= 'Medium'
  }
  if (item.kind === 'metric') item.category ||= 'Leading'
  if (item.kind === 'pulse') item.category ||= 'Morale'
  if (item.kind === 'objective') item.baseline ??= 0
  if (item.kind === 'budget') item.category ||= 'Spend'
  return item
}
