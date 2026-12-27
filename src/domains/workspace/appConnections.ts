import type { catalog } from './integrationCatalog.ts'
export type RemoteApp = Exclude<(typeof catalog)[number], { id: 'googlecalendar' | 'github' }>
export type AppId = RemoteApp['id']
export const setupInfo = {
  linear: {
    label: 'Personal API key',
    help: 'Read access imports your 40 most recently updated assigned issues. Grant issue write access only if you want to publish from Outbox.',
  },
  gmail: {
    label: '',
    help: 'Enable the Gmail API in your Google Cloud project. Import up to 25 threads from one label. Subjects and links are always included. Message bodies and attachments stay in Gmail. Outbox asks for separate approval for each draft or email.',
  },
  slack: {
    label: 'Slack user token',
    help: 'Import mentions with search:read. For Outbox, add chat:write and channels:read. Updates also need channels:history. Use groups:read and groups:history for private channels.',
  },
  gitlab: {
    label: 'GitLab access token',
    help: 'Enter the numeric project ID from GitLab.com and a token with read_api access. Import up to 6 recently updated requests. Choose at least one request status.',
  },
  confluence: {
    label: 'Atlassian API token',
    help: 'Use a standard API token and the numeric space ID from Confluence Cloud space settings. Import up to 6 recently edited pages. Page text includes up to 1,400 characters per page.',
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
    help: 'Give the integration read access to the pages you want to include. Outbox also needs insert and update permissions on the parent page.',
  },
  grafana: {
    label: 'Service account token',
    help: 'Use a Grafana token with permission to read alerts. For Outbox, allow dashboard reads and annotation reads and writes. For a self-hosted site, set WORKSPACE_GRAFANA_URL on the API first.',
  },
  pagerduty: {
    label: 'REST API key',
    help: 'Uses the US REST API. Read-only keys work for imports. Outbox requires a personal key with permission to write incident notes.',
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
  count: number
  error: string | null
  synced: number
  configured: boolean
}
export type Row = { title: string; detail: string; url: string; body: string }
export type Feed = Pick<Status, 'paused' | 'synced' | 'error'> & { rows: Row[]; followUp: boolean }
export type Results<T> = Partial<Record<AppId, T>>
export type Setup = { options: Options; token: string }
export function optionsFor(app: RemoteApp): Options {
  return {
    ...(app.id === 'gmail' ? { label: 'Inbox' } : {}),
    fields: app.fields.map((_, index) => app.id !== 'confluence' || index !== 2),
    targets: [...app.targets],
    site: '',
    email: '',
    project: '',
  }
}
export function setupValid(id: AppId, { options: o, token }: Setup, current: Options | null) {
  if (!o.fields.some(Boolean) || !o.targets.length) return false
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
  if (
    setupInfo[id].label &&
    !token.trim() &&
    (!current || o.site !== current.site || o.email !== current.email)
  )
    return false
  if (id === 'gitlab' || id === 'confluence') {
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
export function connectionState(data: Status | undefined, offline: boolean) {
  if (offline) return 'Unavailable'
  if (!data) return 'Loading…'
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
