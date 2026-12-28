import type { RecordItem } from '../../workspace.ts'

export const tiers = ['Critical', 'Standard', 'Internal'] as const
export const environments = ['Production', 'Staging', 'Development'] as const
export const outcomes = ['Deployed', 'Intervention required', 'Rolled back', 'Pipeline failed'] as const
export const severities = ['SEV1', 'SEV2', 'SEV3', 'SEV4'] as const
export type Service = {
  teamName: string
  tier: (typeof tiers)[number]
  repository?: string
  runbook?: string
  dependencies?: string[]
}
type Event = { serviceId: string; environment: (typeof environments)[number]; at: number; url?: string }
export type Deployment = Event & {
  revision?: string
  committedAt?: number
  outcome: (typeof outcomes)[number]
  recoveredAt?: number
  fixes?: string
}
export type Incident = Event & {
  severity: (typeof severities)[number]
  resolvedAt?: number
  causedBy?: string
}
export function operational(kind: string) {
  return ['service', 'deployment', 'incident'].includes(kind)
}
export function serviceId(row: RecordItem) {
  return row.deployment?.serviceId ?? row.incident?.serviceId ?? row.id
}
export function eventTime(row: RecordItem) {
  return row.deployment?.at ?? row.incident?.at ?? 0
}
export function defaults(row: RecordItem, now: number): RecordItem {
  const event = { serviceId: '', environment: 'Production' as const, at: now }
  if (row.kind === 'service') return { ...row, service: row.service ?? { teamName: '', tier: 'Standard' } }
  if (row.kind === 'deployment') {
    const deployment = row.deployment ?? { ...event, outcome: 'Deployed' as const }
    // Older records can contain an invalid remediation link hidden by the outcome selector.
    if (deployment.outcome === 'Pipeline failed' && deployment.fixes)
      return { ...row, deployment: { ...deployment, fixes: undefined } }
    return { ...row, deployment }
  }
  return { ...row, incident: row.incident ?? { ...event, severity: 'SEV2' } }
}
export function validate(row: RecordItem, items: RecordItem[]) {
  if (!operational(row.kind)) return
  const { service: s, deployment: d, incident: i } = row
  if (row.kind === 'service' && !s?.teamName.trim()) throw Error('Enter the owning team.')
  for (const link of [s?.repository, s?.runbook, d?.url, i?.url]) {
    if (!link) continue
    const url = URL.parse(link)
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      throw Error('Use a full HTTP or HTTPS link without credentials.')
  }
  const event = d ?? i
  if (!event) return
  if (!items.some((x) => x.service && x.id === event.serviceId))
    throw Error('Select a service from the catalog.')
  if (d?.outcome === 'Pipeline failed' && d.fixes)
    throw Error('A failed pipeline cannot remediate an incident.')
  const linkId = d?.fixes ?? i?.causedBy
  if (linkId) {
    const linked = items.find((x) => x.id === linkId)
    const prior = d ? linked?.incident : linked?.deployment
    if (!prior || prior.serviceId !== event.serviceId || prior.environment !== event.environment)
      throw Error('Select a related event for this service and environment.')
    if (linked?.deployment?.outcome === 'Pipeline failed')
      throw Error('A failed pipeline cannot cause an incident.')
    if (prior.at > event.at) throw Error('The linked event must occur first.')
  }
  if (!Number.isFinite(event.at)) throw Error('Enter a valid event time.')
  if (d?.committedAt != null && d.committedAt > d.at) throw Error('Commit time must precede deployment.')
  if (d?.recoveredAt != null && d.recoveredAt < d.at) throw Error('Recovery cannot precede deployment.')
  if (i?.resolvedAt != null && i.resolvedAt < i.at) throw Error('Resolution cannot precede the incident.')
}
export function duration(ms: number) {
  const minutes = Math.round(ms / 60000)
  if (minutes < 1) return ms === 0 ? '0m' : '<1m'
  if (minutes < 60) return minutes + 'm'
  return Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + (minutes % 60) + 'm' : '')
}
export function timestamp(ms: number) {
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
