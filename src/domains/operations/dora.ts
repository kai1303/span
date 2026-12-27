import { moveDay, dateKey } from '../../design-system/dates.ts'
import { duration } from './domain.ts'
import { failure, type Catalog, type Outage, type Release } from './catalog.ts'

export const definitions = [
  ['Deployment frequency', 'Production deployments per week, normalized to the selected number of days.'],
  [
    'Change lead time',
    'Median time from the recorded commit to production. Releases without a commit time are excluded.',
  ],
  [
    'Change failure rate',
    'Share of production deployments needing intervention, rolled back or identified as the cause of an incident.',
  ],
  [
    'Failed deployment recovery time',
    'Median time from a failed deployment to explicit recovery or the last linked incident resolution. Open failures are excluded.',
  ],
  ['Deployment rework rate', 'Share of production deployments made to remediate an incident.'],
] as const
function median(values: number[]) {
  if (!values.length) return undefined
  values.sort((a, b) => a - b)
  return (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2
}
type Evidence = {
  row: Release
  linked: Outage[]
  lead?: number
  failed: boolean
  recovery?: number
  rework: boolean
}
export function dora(c: Catalog, from: string, days: number, team = '', service = '') {
  const start = new Date(from + 'T00:00').getTime()
  const end = new Date(moveDay(from, days) + 'T00:00').getTime()
  const evidence = c.deployments.flatMap((row) => {
    const d = row.deployment
    if (
      d.environment !== 'Production' ||
      d.outcome === 'Pipeline failed' ||
      d.at < start ||
      d.at >= end ||
      (team && team !== c.team(row)) ||
      (service && service !== d.serviceId)
    )
      return []
    const linked = c.byCause.get(row.id) ?? []
    const { failed, restored } = failure(row, linked)
    const lead = d.committedAt != null ? d.at - d.committedAt : undefined
    const recovery = restored != null ? restored - d.at : undefined
    return [{ row, linked, lead, failed, recovery, rework: !!d.fixes }]
  })
  return { evidence, ...summarize(evidence, days) }
}
function summarize(evidence: Evidence[], days: number) {
  const total = evidence.length
  const leads = evidence.flatMap((e) => e.lead ?? [])
  const failures = evidence.filter((e) => e.failed)
  const recovered = failures.flatMap((e) => e.recovery ?? [])
  const rework = evidence.filter((e) => e.rework)
  const rate = (n: number) => (total ? (n / total) * 100 : undefined)
  const values = [
    total ? (total * 7) / days : undefined,
    median(leads),
    rate(failures.length),
    median(recovered),
    rate(rework.length),
  ]
  const counts = [total, leads.length, failures.length, recovered.length, rework.length]
  const denominators = [total, total, total, failures.length, total]
  return { values, counts, denominators }
}
// Bucket by local calendar dates, keeping DST boundaries and missing samples intact.
export function trend(evidence: Evidence[], from: string, days: number, index: number) {
  const step = days <= 14 ? 1 : Math.ceil(days / 10)
  const groups = new Map<number, Evidence[]>()
  for (const e of evidence) {
    const key = dateKey(new Date(e.row.deployment.at))
    const bucket = Math.floor((Date.parse(key) - Date.parse(from)) / 86400000 / step)
    const entries = groups.get(bucket) ?? []
    entries.push(e)
    groups.set(bucket, entries)
  }
  const data = Array.from({ length: Math.ceil(days / step) }, (_, n) => {
    const date = moveDay(from, n * step)
    const entries = groups.get(n) ?? []
    if (index === 0) return { date, value: entries.length }
    const v = summarize(entries, step).values[index]
    return v == null
      ? undefined
      : { date, value: Number((index === 1 || index === 3 ? v / 60000 : v).toFixed(2)) }
  }).filter((p) => p !== undefined)
  return { data, step, unit: [' deployments', ' min', '%', ' min', '%'][index] }
}
export function formatMetric(index: number, value?: number) {
  if (value == null) return '—'
  if (index === 1 || index === 3) return duration(value)
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + (index === 0 ? ' / wk' : '%')
}
