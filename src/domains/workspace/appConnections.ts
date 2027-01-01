import { historyError, type SlackHistory } from './slackHistory.ts'
import type { catalog } from './integrationCatalog.ts'
export type RemoteApp = Exclude<(typeof catalog)[number], { id: 'googlecalendar' | 'github' }>
export type AppId = RemoteApp['id']
export const setupInfo = {
  linear: {
    label: 'Personal API key',
    help: 'Read access imports your 40 most recently updated assigned issues. Grant issue write access only if you want to publish from Outbox.',
  },
  asana: {
    label: 'Asana personal access token',
    help: 'Enter the numeric project ID from the Asana project URL. Span imports up to 50 open task titles from the project, including tasks assigned to others.',
  },
  clickup: {
    label: 'ClickUp personal API token',
    help: 'Copy the list link and enter the number after /li/. Span imports up to 50 open task titles from this home list, excluding subtasks.',
  },
  todoist: {
    label: 'Todoist API token',
    help: 'Enter a project ID or leave it blank to include all projects. Span imports up to 50 active task titles. Find your token in Todoist settings under Integrations.',
  },
  gmail: {
    label: '',
    help: 'Enable the Gmail API in your Google Cloud project. Import up to 25 threads from one label. Subjects and links are always included. Message bodies and attachments stay in Gmail. Outbox asks for separate approval for each draft or email.',
  },
  slack: {
    label: 'Slack user token',
    help: 'Use your Slack user token. Mentions need search:read. Sending from Outbox also needs chat:write and channel access.',
  },
  gitlab: {
    label: 'GitLab access token',
    help: 'Enter the numeric project ID from GitLab.com and a token with read_api access. Import up to 6 recently updated requests. Choose at least one request status.',
  },
  confluence: {
    label: 'Atlassian API token',
    help: 'Use a standard API token and the numeric space ID from Confluence Cloud space settings. Import up to 6 recently edited pages. Page text includes up to 1,400 characters per page. Knowledge also needs Page links and separate selection in Review.',
  },
  jira: {
    label: 'Atlassian API token',
    help: 'Use a Jira Cloud API token for your account. Import up to 50 active sprint issues. Outbox needs permission to create and edit tasks in this project.',
  },
  googlemeet: {
    label: '',
    help: 'Authorize read access to Meet records. Import transcripts and suggested actions from five recent meetings. Creating a Meet link in Outbox asks for separate approval.',
  },
  googledrive: {
    label: '',
    help: 'Authorize Drive metadata access. Outbox asks for separate consent to save documents in My Drive.',
  },
  notion: {
    label: 'Internal integration secret',
    help: 'Share pages with a read-enabled integration. Import up to 50 recent pages. Optional Page text reads up to 1,400 characters of top-level text on six pages. Knowledge also needs Page links and separate selection in Review. Outbox also needs insert and update permissions on the parent page.',
  },
  grafana: {
    label: 'Service account token',
    help: 'Use a Grafana token with permission to read alerts. For Outbox, allow dashboard reads and annotation reads and writes. For a self-hosted site, set WORKSPACE_GRAFANA_URL on the API first.',
  },
  pagerduty: {
    label: 'REST API key',
    help: 'Uses the US REST API. Read-only keys work for imports. Outbox requires a personal key with permission to write incident notes.',
  },
  sentry: {
    label: 'Bearer token (event:read)',
    help: 'Use a Sentry SaaS token with event:read and enter the organization slug. Only unresolved issues are read into Insights.',
  },
  datadog: {
    label: '',
    help: 'Use Datadog US1 API and application keys with monitors_read. Both keys stay in Keychain and only read monitors into Insights.',
  },
} satisfies Record<AppId, { label: string; help: string }>
export const destinations: Record<string, string> = {
  'My tasks': 'tasks',
  Projects: 'projects',
  Delivery: 'roadmap',
  Team: 'team',
  Documents: 'documents',
  Insights: 'insights',
}
export type Options = {
  slackHistory?: SlackHistory
  notionPageText?: boolean
  label?: string
  fields: boolean[]
  targets: string[]
  site: string
  email: string
  project: string
}
export type Status = {
  version: number
  connected: boolean
  options: Options | null
  busy: boolean
  paused: boolean
  historyCount?: number | null
  count: number
  error: string | null
  synced: number
  configured: boolean
}
export type Row = { title: string; detail: string; url: string; body: string }
export type Feed = Pick<Status, 'paused' | 'synced' | 'error'> & { rows: Row[]; followUp: boolean }
export type Results<T> = Partial<Record<AppId, T>>
export type Setup = { options: Options; token: string; apiKey?: string; applicationKey?: string }
export function optionsFor(app: RemoteApp): Options {
  return {
    ...(app.id === 'notion' ? { notionPageText: false } : {}),
    ...(app.id === 'gmail' ? { label: 'Inbox' } : {}),
    fields: app.fields.map((_, index) => app.id !== 'confluence' || index !== 2),
    targets: [...app.targets],
    site: '',
    email: '',
    project: '',
  }
}
export function setupValid(
  id: AppId,
  { options: o, token, apiKey = '', applicationKey = '' }: Setup,
  current: Options | null,
) {
  if (o.notionPageText !== undefined && (id !== 'notion' || typeof o.notionPageText !== 'boolean'))
    return false
  if (id === 'notion' && (o.site || o.project || o.email || o.label)) return false
  if (o.slackHistory && (id !== 'slack' || historyError(o.slackHistory))) return false
  if (o.fields.length !== 3 || o.fields.some((field) => typeof field !== 'boolean')) return false
  const data = o.fields.some(Boolean) || o.notionPageText
  if ((!o.slackHistory || o.fields[0]) && (!data || !o.targets.length)) return false
  if (id === 'gmail') {
    const label = o.label?.trim()
    return (
      !!label &&
      !token &&
      o.email === (current?.email ?? '') &&
      new TextEncoder().encode(label).length <= 225 &&
      !/[\u0000-\u001f\u007f]/.test(label) &&
      !/^(draft|spam|trash)$/i.test(label)
    )
  }
  if (id !== 'datadog' && (apiKey || applicationKey)) return false
  if (id === 'asana' || id === 'clickup' || id === 'todoist') {
    if (o.email || o.site || o.label || !/^[\x21-\x7e]{0,4096}$/.test(token) || (!current && !token))
      return false
    if (
      o.targets.some((t) => t !== 'My tasks' && (id === 'todoist' || t !== 'Projects')) ||
      new Set(o.targets).size !== o.targets.length
    )
      return false
    if (id === 'todoist') return /^[a-zA-Z0-9]{0,64}$/.test(o.project)
  }
  if (id === 'sentry') {
    return (
      /^[a-z0-9][a-z0-9_-]{0,49}$/.test(o.project) &&
      (!!token.trim() || (!!current && current.project === o.project)) &&
      /^[\x21-\x7e]{0,4096}$/.test(token)
    )
  }
  if (id === 'datadog') {
    if (token) return false
    const valid = (key: string) => key.length > 0 && key.length <= 4096 && /^[\x21-\x7e]+$/.test(key)
    return current
      ? (!apiKey && !applicationKey) || (valid(apiKey) && valid(applicationKey))
      : valid(apiKey) && valid(applicationKey)
  }
  if (
    setupInfo[id].label &&
    !token.trim() &&
    (!current || o.site !== current.site || o.email !== current.email)
  )
    return false
  if (id === 'gitlab' || id === 'confluence' || id === 'asana' || id === 'clickup') {
    if (!/^[1-9][0-9]{0,18}$/.test(o.project) || BigInt(o.project) > 9223372036854775807n) return false
    if (id === 'gitlab') return !o.site && !o.email && (o.fields[0] || o.fields[1])
  }
  if ((id === 'grafana' || id === 'jira') && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(o.site)) return false
  return (
    (id !== 'jira' && id !== 'confluence') ||
    (/^https:\/\/[a-z0-9-]+\.atlassian\.net$/.test(o.site) &&
      /^[^\s@]+@[^\s@]+$/.test(o.email) &&
      /^[A-Z0-9_]{1,50}$/.test(o.project))
  )
}

export const loadingConnection = 'Loading…'

export function connectionState(data: Status | undefined, offline: boolean) {
  if (offline) return 'Unavailable'
  if (!data) return loadingConnection
  if (data.busy) return data.connected ? 'Syncing…' : 'Connecting…'
  if (!data.connected) return data.configured ? 'Not connected' : 'Setup required'
  if (data.error) return 'Needs attention'
  return data.paused ? 'Paused' : 'Connected'
}
export function statusTone(state: string) {
  switch (state) {
    case 'Connected':
      return 'positive'
    case 'Paused':
    case 'Setup required':
      return 'warning'
    case 'Unavailable':
    case 'Needs attention':
      return 'negative'
    case 'Not connected':
    case 'Example':
      return 'neutral'
    default:
      return 'accent'
  }
}
