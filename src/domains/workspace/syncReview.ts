import type { AgentId } from './agents.ts'
import { draftItem } from '../../workspace.ts'
export const sources = {
  gmail: { name: 'Gmail', detail: 'Up to 6 synced threads. Subject and selected metadata only.' },
  slack: {
    name: 'Slack',
    detail: 'Up to 6 recent mentions with message text. Enable Mentions in Slack setup.',
  },
  github: {
    name: 'GitHub',
    detail: '2 open and 3 merged pull requests per repository, with descriptions, status and comments.',
  },
  asana: { name: 'Asana', detail: 'Up to 6 synced task titles and selected details.' },
  clickup: { name: 'ClickUp', detail: 'Up to 6 synced task titles and selected details.' },
  todoist: { name: 'Todoist', detail: 'Up to 6 synced task titles and selected details.' },
  linear: {
    name: 'Linear',
    detail: '6 recently updated assigned issues, with descriptions, due dates and comments.',
  },
  gitlab: {
    name: 'GitLab',
    detail: 'Up to 6 open or merged requests in one project, with descriptions if enabled.',
  },
  jira: {
    name: 'Jira',
    detail:
      '6 active sprint issues with status, due dates, descriptions and selected blocker or carryover details.',
  },
  confluence: {
    name: 'Confluence',
    detail: '6 recently edited pages from one space. Includes excerpts if Page text is enabled.',
  },
  notion: { name: 'Notion', detail: '6 recently edited shared pages. Selected titles and edit dates only.' },
  googlemeet: {
    name: 'Google Meet',
    detail: 'Up to 5 synced meetings, including selected transcript excerpts and action items.',
  },
  googledrive: {
    name: 'Google Drive',
    detail: '6 synced files. Selected names and dates only. File contents stay in Drive.',
  },
  googlecalendar: {
    name: 'Google Calendar',
    detail:
      'Up to 6 upcoming events. Your agent can suggest prep from titles and times. Private and declined events are excluded.',
  },
  grafana: { name: 'Grafana', detail: 'Up to 6 alerts with selected states and service labels.' },
  pagerduty: {
    name: 'PagerDuty',
    detail: 'Up to 6 recent incidents and on-call entries with selected severity and resolution details.',
  },
  sentry: { name: 'Sentry', detail: 'Up to 6 unresolved issues with project, level and last-seen details.' },
  datadog: { name: 'Datadog', detail: 'Up to 6 US1 monitors with state and monitor links.' },
} as const
export type SourceId = keyof typeof sources
export type Source = { id: SourceId; binding: string; scope: string }
export type Proposal = {
  id: string
  kind: 'Preparation' | 'Risk' | 'Action' | 'Commitment' | 'Decision'
  title: string
  detail: string
  evidence: { app: SourceId; title: string; url: string }[]
}
export type SyncState = {
  knowledge?: import('./knowledge.ts').Knowledge
  version: number
  available: Source[]
  stage: string
  error: string | null
  pending: Proposal[]
  history: {
    at: number
    error: string | null
    automation?: string
    briefing?: boolean
    agent?: AgentId
    secondAgent?: AgentId | null
    secondProfile?: string | null
    calendarDetails?: boolean
    added: number
    records: number
    sources: { app: SourceId; count?: number; error?: string }[]
  }[]
}
export function planFor(
  state: SyncState,
  selected: Source[],
  gmailText: boolean,
  calendarDetails = false,
  agent?: AgentId,
) {
  if (!selected.length || state.stage || new Set(selected.map((s) => s.id)).size !== selected.length) return
  if (
    selected.some(
      (s) => !state.available.some((a) => a.id === s.id && a.binding === s.binding && a.scope === s.scope),
    )
  )
    return
  if (gmailText && !selected.some((s) => s.id === 'gmail')) return
  if (calendarDetails && !selected.some((s) => s.id === 'googlecalendar')) return
  return {
    version: state.version,
    ...(agent ? { agent } : {}),
    sources: selected,
    gmailText,
    ...(calendarDetails ? { calendarDetails: true } : {}),
  }
}
export type SyncRun = SyncState['history'][number]

// History has provider names, not authorization. Rebind to current scopes and require a new run.
export function retrySelection(run: SyncRun, available: Source[]) {
  const failures = run.sources.filter((s) => s.error)
  const requested = run.error || !failures.length ? run.sources : failures
  const selected = available.filter((source) => requested.some((s) => s.app === source.id))
  const missing = requested
    .filter((s) => !selected.some((source) => source.id === s.app))
    .map((s) => sources[s.app].name)
  return { selected, missing, gmailText: false, calendarDetails: false }
}

export type Preview = Pick<Proposal, 'title' | 'detail'>
export function suggestedTask(item: Proposal, preview: Preview = item) {
  const links = item.evidence.map((e) => sources[e.app].name + (e.url ? ' · ' + e.url : ''))
  return {
    ...draftItem('issue'),
    id: item.id,
    title: preview.title.trim(),
    body: [preview.detail.trim(), ...links].filter(Boolean).join('\n\n'),
  }
}
