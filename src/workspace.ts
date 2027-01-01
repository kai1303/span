import { detachEvidence } from './domains/people/growth/skills/evidenceLinks.ts'
export const stages = ['Backlog', 'Planned', 'In Progress', 'Completed', 'Canceled'] as const
export type Stage = (typeof stages)[number]
export const kinds = [
  'project',
  'issue',
  'document',
  'link',
  'person',
  'position',
  'candidate',
  'meeting',
  'growth',
  'delegation',
  'risk',
  'stakeholder',
  'decision',
  'commitment',
  'objective',
  'strategy',
  'budget',
  'metric',
  'pulse',
  'report',
  'service',
  'deployment',
  'incident',
] as const
export type Kind = (typeof kinds)[number]
export const names: Record<Kind, string> = {
  project: 'project',
  issue: 'task',
  document: 'document',
  link: 'link',
  person: 'team member',
  position: 'position',
  candidate: 'candidate',
  meeting: 'meeting',
  growth: 'growth note',
  delegation: 'delegation',
  risk: 'risk or dependency',
  stakeholder: 'stakeholder',
  decision: 'decision',
  commitment: 'commitment',
  objective: 'objective',
  strategy: 'initiative',
  budget: 'budget item',
  metric: 'metric',
  pulse: 'team check-in',
  report: 'report',
  service: 'service',
  deployment: 'deployment',
  incident: 'incident',
}

export type KeyResult = {
  id: string
  title: string
  baseline?: number
  value?: number
  goal?: number
  unit?: string
  history?: { date: string; value: number }[]
}

import type { Service, Deployment, Incident } from './domains/operations/domain.ts'
import type { executions, levels, signals } from './domains/people/delegation/model.ts'
export type RecordItem = {
  systemAccess?: import('./domains/people/onboarding/model.ts').Task[]
  offboarding?: import('./domains/people/offboarding/model.ts').Departure
  onboarding?: import('./domains/people/onboarding/model.ts').Plan
  candidate?: import('./domains/hiring/model.ts').CandidateData
  position?: import('./domains/hiring/model.ts').PositionData
  execution?: (typeof executions)[number]
  autonomy?: 'Retained' | (typeof levels)[number]
  nextStep?: (typeof signals)[number]
  service?: Service
  deployment?: Deployment
  incident?: Incident
  capacityPlan?: import('./domains/delivery/capacity/model.ts').CapacityPlan
  effortDays?: number
  actualCost?: number
  actualBenefit?: number
  resultTitle?: string
  keyResults?: KeyResult[]
  id: string
  kind: Kind
  title: string
  body: string
  projectId: string
  status: Stage
  start: string
  target: string
  team: boolean
  updated: number
  pinned: boolean
  summary?: string
  projectIcon?: string
  projectColor?: string
  priority?: 'Urgent' | 'High' | 'Medium' | 'Low'
  labels?: string[]
  attachments?: { name: string; size: number; base64: string }[]
  watching?: boolean
  reactions?: string[]
  comments?: {
    id: string
    body: string
    at: number
    replyTo?: string
    reactions?: string[]
    attachments?: RecordItem['attachments']
  }[]
  people?: string[]
  objectiveId?: string
  sourceId?: string
  role?: string
  githubId?: string
  cadence?: string
  daysOff?: { start: string; end: string }[]
  skillReviews?: import('./domains/people/growth/skills/assessment.ts').Review[]
  power?: 'High' | 'Low'
  interest?: 'High' | 'Low'
  communication?: string
  rationale?: string
  owner?: string
  category?: string
  health?: string
  time?: string
  location?: string
  joinUrl?: string
  minutes?: number
  focusDate?: string
  focusTime?: string
  unit?: string
  baseline?: number
  value?: number
  goal?: number
  history?: { date: string; value: number }[]
  checkpoint?: { note: string; at: number }
  standupThrough?: number
  completedAt?: number
}
export type NotificationReason = 'prep' | 'risk' | 'overdue' | 'decision' | 'today' | 'soon'
export type NotificationState = 'unread' | 'dismissed' | { snoozedUntil: number }
export type NotificationReads = Record<
  string,
  { updated: number; reason: NotificationReason | 'briefing'; state?: NotificationState }
>
export type ActionReceipt = {
  label?: string | null
  id: number
  key: string
  at: number
  field: 'rejected' | 'scenario' | 'created' | 'owner' | 'status' | 'target' | 'claim' | 'comparison'
  record: string | null
  before: string | { id: string; updated: number; patch?: Partial<RecordItem> }[] | null
  after: string | null
  updated?: number
  undone: number | null
}
export type Workspace = {
  actions?: ActionReceipt[]
  notificationReads?: NotificationReads
  items: RecordItem[]
  descriptions: Record<string, string>
  readAt: number
}

export const emptyWorkspace: Workspace = { items: [], descriptions: {}, readAt: 0 }
export const storageKey = 'daymark.workspace.v1'

export function draftItem(kind: Kind, team = false, projectId = ''): RecordItem {
  return {
    id: crypto.randomUUID(),
    kind,
    title: '',
    body: '',
    projectId,
    status: 'Backlog',
    start: '',
    target: '',
    team,
    updated: 0,
    pinned: false,
  }
}

export function saveItem(data: Workspace, entry: RecordItem): Workspace {
  const row: RecordItem = { ...entry, title: entry.title.trim(), updated: Date.now() }
  if (!row.title) throw new Error('Enter a title.')
  if (row.kind === 'link' && !['https:', 'http:'].includes(URL.parse(row.body)?.protocol ?? ''))
    throw new Error('Enter a full http or https URL.')
  if (row.start && row.target && row.target < row.start)
    throw new Error('Target must be on or after the start date.')
  if (row.kind === 'meeting' && (!row.start || !row.time || !row.minutes || row.minutes < 1))
    throw Error('Set a date, time and duration.')
  if (row.kind === 'meeting' && row.category === '1:1' && !row.people?.length)
    throw Error('Select a person for the 1:1.')
  const old = data.items.find((i) => i.id === row.id)
  if (row.status === 'Completed') row.completedAt = old?.completedAt ?? row.updated
  else delete row.completedAt
  if (row.kind === 'issue' && ['Completed', 'Canceled'].includes(row.status)) {
    delete row.focusTime
    delete row.focusDate
  }
  if (row.value !== undefined && row.value !== old?.value) {
    const date = new Date(row.updated).toLocaleDateString('sv-SE')
    row.history = [...(old?.history ?? []).filter((p) => p.date !== date), { date, value: row.value }]
  }
  const parent = row.projectId && data.items.find((i) => i.kind === 'project' && i.id === row.projectId)
  if (parent) row.team = parent.team
  else row.projectId = ''
  return withSavedRecord(data, row)
}

export function withSavedRecord(data: Workspace, row: RecordItem): Workspace {
  return {
    ...data,
    items: [
      row,
      ...data.items
        .filter((i) => i.id !== row.id)
        .map((i) => {
          if (row.kind === 'project' && i.projectId === row.id && i.team !== row.team)
            return { ...i, team: row.team }
          if (
            (row.kind === 'meeting' || row.kind === 'growth') &&
            i.skillReviews &&
            !row.people?.includes(i.id)
          )
            return detachEvidence(i, row.id)
          return i
        }),
    ],
  }
}

export function removeItem(data: Workspace, id: string) {
  return {
    ...data,
    items: data.items
      .filter((i) => i.id !== id)
      .map((i) => {
        const r = { ...detachEvidence(i, id) }
        if (r.projectId === id) r.projectId = ''
        if (r.people?.includes(id)) r.people = r.people.filter((p) => p !== id)
        if (r.owner === id) {
          delete r.owner
          if (r.kind === 'delegation') {
            r.autonomy = 'Retained'
            delete r.nextStep
          }
        }
        if (r.sourceId === id) delete r.sourceId
        if (r.objectiveId === id) delete r.objectiveId
        return r
      }),
  }
}

export function byRecent(items: RecordItem[]) {
  return [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)
}

export function timeline(items: RecordItem[]) {
  const day = 86400000
  const dated = items
    .flatMap((i) => [i.start, i.target])
    .filter(Boolean)
    .map(Date.parse)
  const first = dated.length ? Math.min(...dated) : Date.now()
  const last = Math.max(first + 6 * day, ...dated)
  return {
    first,
    last,
    position: (i: RecordItem) => {
      const start = Date.parse(i.start || i.target)
      const end = Date.parse(i.target || i.start)
      const total = last - first + day
      return { left: ((start - first) * 100) / total + '%', width: ((end - start + day) * 100) / total + '%' }
    },
  }
}
