import { mailTarget } from './gmail.ts'
import type { RecordItem } from '../../workspace.ts'

export const providers = {
  gmail: 'Gmail',
  github: 'GitHub',
  linear: 'Linear',
  slack: 'Slack',
  jira: 'Jira',
  googlemeet: 'Google Meet',
  googledrive: 'Google Drive',
  notion: 'Notion',
  grafana: 'Grafana',
  pagerduty: 'PagerDuty',
  googlecalendar: 'Google Calendar',
}
export type Provider = keyof typeof providers
export const phases = {
  queued: 'Queued',
  authorizing: 'Awaiting Google',
  sending: 'Sending',
  sent: 'Published',
  failed: 'Failed',
  conflict: 'Changed remotely',
  uncertain: 'Delivery unknown',
}
export type Job = {
  id: string
  record: string
  provider: Provider
  target: string
  phase: keyof typeof phases
  message: string
  url: string | null
  at: number
  description: boolean
  overwrite: boolean
  unchanged?: boolean
}
export type Queue = { jobs: Job[]; history: Job[]; version: number }
export type Review = Pick<Queue, 'jobs' | 'version'> & {
  kind: 'issue' | 'meeting' | 'document' | 'incident' | 'deployment'
  tooLong: boolean
  choices: {
    gmail: string | null
    googledrive: boolean
    notion: boolean
    grafana: string | null
    pagerduty: boolean
    repos: string[]
    linear: boolean
    slack: boolean
    jira: string | null
    googlemeet: boolean
    calendar: string | null
  }
  preview: { title: string; start: string | null; end: string | null; description: null }
  body: string | null
}

export function publishable(item: RecordItem) {
  return (
    ['meeting', 'deployment', 'incident'].includes(item.kind) ||
    (item.kind === 'document' && item.category?.toLowerCase() !== 'meeting notes') ||
    (item.kind === 'issue' && !item.labels?.some((l) => l.toLowerCase() === 'milestone'))
  )
}
export function active(job: Job) {
  return ['queued', 'authorizing', 'sending'].includes(job.phase)
}
export function destinations({
  gmail,
  repos,
  linear,
  calendar,
  slack,
  jira,
  googlemeet,
  googledrive,
  notion,
  grafana,
  pagerduty,
}: Review['choices']) {
  const choices: Provider[] = []
  if (calendar) choices.push('googlecalendar')
  if (googlemeet) choices.push('googlemeet')
  if (repos.length) choices.push('github')
  if (linear) choices.push('linear')
  if (slack) choices.push('slack')
  if (jira) choices.push('jira')
  if (googledrive) choices.push('googledrive')
  if (notion) choices.push('notion')
  if (grafana) choices.push('grafana')
  if (pagerduty) choices.push('pagerduty')
  if (gmail) choices.push('gmail')
  return choices
}
export function requestFor(
  data: Review,
  provider: Provider,
  target: string,
  description: boolean,
  overwrite: boolean,
  confirmedRecipient = '',
) {
  const job = data.jobs.find((j) => j.provider === provider && j.target === target)
  const choices = data.choices
  if (!destinations(choices).includes(provider) || !target) return
  const mail = provider === 'gmail' ? mailTarget(target) : undefined
  if (mail?.mode === 'send' && (!description || !data.body || mail.to !== confirmedRecipient)) return
  const valid = {
    gmail: !!mail && mail.from === choices.gmail && (data.kind === 'issue' || data.kind === 'document'),
    github: choices.repos.includes(target),
    linear: /^[A-Z0-9_]{1,32}$/.test(target),
    slack: /^[CG][A-Z0-9]{7,31}$/.test(target),
    jira: choices.jira === target,
    googlecalendar: choices.calendar === target,
    googlemeet: target === 'Google Meet',
    googledrive: target === 'My Drive',
    notion: notionPage(target) === target,
    grafana:
      !!choices.grafana &&
      target.startsWith(choices.grafana + '/d/') &&
      /^[A-Za-z0-9_-]{1,40}$/.test(target.slice(choices.grafana.length + 3)),
    pagerduty: /^[A-Z][A-Z0-9]{5,31}$/.test(target),
  }[provider]
  if (limitWarning(data, provider, description)) return
  if (provider === 'googlemeet' && job?.phase === 'sent') return
  if (job?.unchanged && job.description === description) return
  if (!valid || (job && (active(job) || job.phase === 'uncertain')) || !!job?.overwrite !== overwrite) return
  return {
    provider,
    target,
    ...(mail?.mode === 'send' ? { confirmSend: confirmedRecipient } : {}),
    version: data.version,
    preview: { ...data.preview, description: description ? data.body : null },
    overwrite,
  }
}

export function limitWarning(data: Review, provider: Provider, description: boolean) {
  const length = Array.from(data.preview.title).length
  if (
    provider === 'pagerduty' &&
    description &&
    data.body &&
    length + 40 + Array.from(data.body).length > 2000
  )
    return 'The incident note exceeds 2,000 characters. Omit the details or shorten them.'
  if (provider === 'jira' && length > 255) return 'Jira summaries allow up to 255 characters.'
  if (provider === 'slack' && description && data.body && length + 2 + Array.from(data.body).length > 3000)
    return 'This message exceeds 3,000 characters. Omit the description or shorten it in the task.'
  return ''
}

export const guidance: Record<Provider, string> = {
  gmail: 'The title becomes the subject. Each action asks for Google approval.',
  googledrive:
    'Choose a Google account to save a Markdown file in My Drive. Publishing never changes file sharing.',
  notion:
    'Publish a child page under the selected parent. Its readers can see the new page. Updates change the title and the included paragraph only.',
  grafana: 'Mark the event time on this dashboard. Updates replace the text of the linked annotation.',
  pagerduty:
    'Post a note as the owner of the personal API key. Publishing again replaces that note. Incident status and escalation stay unchanged.',
  github: 'Anyone with repository access can see this issue. Public repositories are visible to everyone.',
  linear: 'Anyone with access to the Linear team can see this issue. Your API key needs write access.',
  jira: 'Creates a Task in the connected Jira project. People with access to the issue can see these fields.',
  slack:
    'Posts as you to this channel, including any external members. Use the channel ID from Slack’s channel details.',
  googlecalendar:
    'Google will ask for permission for this publication. Only the title and time of this occurrence are sent. No notes or guests.',
  googlemeet:
    'Choose a Google account to create a restricted Meet link. No meeting details are sent. This does not schedule an event or invite guests.',
}

export function notionPage(value: string) {
  let text = value.trim()
  if (text.startsWith('https://')) {
    const url = URL.parse(text)
    if (!url || !/(^|\.)notion\.(so|site)$/.test(url.hostname)) return ''
    text = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
  }
  const match = text.match(
    /(?:^|-)([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})$/i,
  )
  return match && !/^0+$/.test(match.slice(1).join('')) ? match.slice(1).join('-').toLowerCase() : ''
}
export const setupHint: Record<Review['kind'], string> = {
  issue: 'GitHub, Linear, Slack, Jira or Gmail',
  meeting: 'Google Meet or Google Calendar with your primary calendar selected',
  document: 'Google Drive, Notion or Gmail',
  deployment: 'Grafana',
  incident: 'Grafana or PagerDuty',
}
