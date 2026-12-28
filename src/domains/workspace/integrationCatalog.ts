import { isContributor } from './identity.ts'
import type { integrationIcons } from './integrationIcons.ts'

export const categories = [
  'All apps',
  'Engineering',
  'Planning',
  'Communication',
  'Knowledge',
  'Operations',
] as const
export const availability = ['Any status', 'Connected', 'Not connected', 'Available', 'Planned'] as const
export type Category = (typeof categories)[number]
export type Availability = (typeof availability)[number]
type App = {
  id: keyof typeof integrationIcons
  name: string
  color: string
  category: Exclude<Category, 'All apps'>
  description: string
  source: string
  targets: string[]
  fields: string[]
}
export const catalog = [
  {
    id: 'googlecalendar',
    name: 'Google Calendar',
    color: '#76aaff',
    category: 'Planning',
    description: 'See upcoming meetings, guests and video links on Home and Calendar.',
    source: 'Events',
    targets: ['Calendar', 'Home'],
    fields: ['Guests', 'Conference links', 'Locations'],
  },
  {
    id: 'github',
    name: 'GitHub',
    color: '#f1f1f3',
    category: 'Engineering',
    description: 'Find pull requests waiting for review and see how long changes take to merge.',
    source: 'Pull requests',
    targets: ['Delivery', 'Insights'],
    fields: ['Review requests', 'Time to first review', 'Merge time'],
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    color: '#fc8352',
    category: 'Engineering',
    description:
      'Review open merge requests and follow up on recently merged work in one GitLab.com project.',
    source: 'Merge requests',
    targets: ['My tasks', 'Projects'],
    fields: ['Open merge requests', 'Merged requests', 'Descriptions'],
  },
  {
    id: 'confluence',
    name: 'Confluence',
    color: '#5f9eff',
    category: 'Knowledge',
    description: 'Keep decisions and recently edited specs from one Confluence Cloud space in view.',
    source: 'Pages',
    targets: ['Documents', 'Projects'],
    fields: ['Page titles', 'Page links', 'Page text'],
  },
  {
    id: 'linear',
    name: 'Linear',
    color: '#9598ff',
    category: 'Planning',
    description: 'Follow project updates, cycle progress and blocked issues alongside your tasks.',
    source: 'Issues',
    targets: ['My tasks', 'Projects'],
    fields: ['Issue status and assignee', 'Project updates', 'Cycle progress'],
  },
  {
    id: 'gmail',
    name: 'Gmail',
    color: '#f18179',
    category: 'Communication',
    description: 'Follow up on email threads and turn saved tasks or documents into drafts and messages.',
    source: 'Threads',
    targets: ['My tasks', 'Documents'],
    fields: ['Sender', 'Received date', 'Unread status'],
  },
  {
    id: 'slack',
    name: 'Slack',
    color: '#df94dc',
    category: 'Communication',
    description: 'Keep track of mentions and turn follow-ups from conversations into tasks.',
    source: 'Mentions',
    targets: ['My tasks'],
    fields: ['Mentions', 'Thread links', 'Follow-up reminders'],
  },
  {
    id: 'jira',
    name: 'Jira',
    color: '#649aff',
    category: 'Planning',
    description: 'Track sprint commitments, open blockers and work carried into the next sprint.',
    source: 'Sprints',
    targets: ['Projects', 'Delivery'],
    fields: ['Sprint scope', 'Blockers', 'Carryover'],
  },
  {
    id: 'googlemeet',
    name: 'Google Meet',
    color: '#58c9a2',
    category: 'Communication',
    description: 'Bring meeting transcripts and action items into your meeting notes.',
    source: 'Meetings',
    targets: ['Documents', 'My tasks'],
    fields: ['Meeting details', 'Transcripts', 'Action items'],
  },
  {
    id: 'googledrive',
    name: 'Google Drive',
    color: '#ffcc68',
    category: 'Knowledge',
    description: 'Find shared documents and link design briefs or meeting notes to a project.',
    source: 'Files',
    targets: ['Documents', 'Projects'],
    fields: ['File names', 'Document links', 'Last modified dates'],
  },
  {
    id: 'notion',
    name: 'Notion',
    color: '#ebebef',
    category: 'Knowledge',
    description: 'Keep team handbooks, decision records and project specs close to your work.',
    source: 'Pages',
    targets: ['Documents'],
    fields: ['Page titles', 'Page links', 'Last edited dates'],
  },
  {
    id: 'grafana',
    name: 'Grafana',
    color: '#ffa959',
    category: 'Operations',
    description: 'Review service health and see which alerts need attention during a release.',
    source: 'Alerts',
    targets: ['Insights'],
    fields: ['Alert state', 'Service labels', 'Dashboard links'],
  },
  {
    id: 'pagerduty',
    name: 'PagerDuty',
    color: '#65da86',
    category: 'Operations',
    description: 'Check on-call coverage, incident severity and time to resolution.',
    source: 'Incidents',
    targets: isContributor ? (['Insights'] as const) : (['Insights', 'Team'] as const),
    fields: ['On-call rotations', 'Incident severity', 'Resolution time'],
  },
] as const satisfies readonly App[]

export type IntegrationId = (typeof catalog)[number]['id']
export type Connections<T = unknown> = Partial<
  Record<
    IntegrationId,
    {
      connected: boolean
      state: string
      details: T
      busy: boolean
      syncing?: boolean
      targets?: readonly string[]
    }
  >
>

export function filterIntegrations(
  connections: Connections,
  mine: boolean,
  category: Category,
  filter: Availability,
) {
  return catalog.filter((app) => {
    const connection = connections[app.id]
    if ((mine || filter === 'Connected') && !connection?.connected) return false
    if (filter === 'Not connected' && (!connection || connection.connected)) return false
    if ((filter === 'Available' && !connection) || (filter === 'Planned' && connection)) return false
    if (category !== 'All apps' && category !== app.category) return false
    return true
  })
}
