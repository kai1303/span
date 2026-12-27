import type { AgentId } from './agents.ts'
import type { Source, SourceId, Proposal } from './syncReview.ts'
export const frequencies = {
  weekdays: 'Weekdays',
  daily: 'Every day',
  weekly: 'Weekly',
  fourHours: 'Every 4 hours',
  meeting: '30 min before meetings',
}
export type Frequency = keyof typeof frequencies
export const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export type Config = {
  name: string
  instructions: string
  agent: AgentId
  frequency: Frequency
  time: string
  weekday: number
  enabled: boolean
  briefing: boolean
  calendarDetails: boolean
  sources: Source[]
}
export type Automation = {
  id: string
  config: Config
  next: number | null
  last: null | { at: number; error: string | null; items: Proposal[]; added: number }
}
export type Listing = {
  version: number
  available: Source[]
  rules: Automation[]
  active: string | null
  pending: number
  stage: string
  offset: string
}
export type Template = Pick<Config, 'name' | 'instructions' | 'frequency' | 'time' | 'briefing'> & {
  suggested: SourceId[]
}
export const templates: Template[] = [
  {
    name: 'Morning briefing',
    frequency: 'weekdays',
    time: '08:00',
    briefing: true,
    suggested: [],
    instructions:
      'Summarize urgent decisions, upcoming meetings and open commitments. Put the most time-sensitive items first.',
  },
  {
    name: 'Meeting preparation',
    frequency: 'meeting',
    time: '09:00',
    briefing: false,
    suggested: ['googlecalendar', 'linear', 'slack'],
    instructions:
      'Prepare a short checklist for each imminent meeting. Include relevant blockers and materials only when explicitly linked.',
  },
  {
    name: 'Engineering blockers',
    frequency: 'fourHours',
    time: '09:00',
    briefing: false,
    suggested: ['github', 'linear', 'jira'],
    instructions:
      'Find work blocked by dependencies, missing reviews or unresolved decisions. Identify a concrete next step for each blocker.',
  },
  {
    name: 'Follow-up detection',
    frequency: 'weekdays',
    time: '17:00',
    briefing: false,
    suggested: ['gmail', 'slack', 'googlemeet'],
    instructions:
      'Find outstanding promises, requests for a reply and decisions that still need a follow-up.',
  },
  {
    name: 'Weekly engineering report',
    frequency: 'weekly',
    time: '16:00',
    briefing: true,
    suggested: [],
    instructions:
      'Draft engineering highlights, delivery risks and outstanding decisions for the weekly review. State when the available evidence covers only part of the week.',
  },
]
export function draftAutomation(agent: AgentId, available: Source[], template?: Template): Config {
  const defaults = template ?? {
    name: '',
    frequency: 'weekdays',
    time: '09:00',
    instructions: '',
    briefing: false,
    suggested: [],
  }
  const { suggested, ...fields } = defaults
  return {
    ...fields,
    agent,
    weekday: 4,
    enabled: false,
    calendarDetails: false,
    sources: template ? available.filter((s) => !suggested.length || suggested.includes(s.id)) : [],
  }
}
export function describe(c: Pick<Config, 'frequency' | 'time' | 'weekday'>) {
  if (c.frequency === 'meeting' || c.frequency === 'fourHours') return frequencies[c.frequency]
  return (c.frequency === 'weekly' ? days[c.weekday] + 's' : frequencies[c.frequency]) + ' · ' + c.time
}
export function connected(s: Source, available: Source[]) {
  return available.some((a) => s.id === a.id && s.binding === a.binding && s.scope === a.scope)
}
export function changeAgent(c: Config, agent: AgentId): Config {
  return c.agent === agent ? c : { ...c, agent, sources: [], calendarDetails: false, enabled: false }
}
export function problem(c: Config, available: Source[]) {
  if (!c.name.trim() || !c.instructions.trim()) return 'Add a name and instructions.'
  if (!c.sources.length) return 'Choose at least one source.'
  if (c.sources.some((s) => !connected(s, available))) return 'Review changed sources before saving.'
  if ((c.frequency === 'meeting' || c.calendarDetails) && !c.sources.some((s) => s.id === 'googlecalendar'))
    return 'Include Google Calendar or change the schedule.'
  return ''
}
