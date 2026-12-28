import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { active } from './policy.ts'
import { measureDelivery } from './forecast.ts'

export type Calibration = {
  days: number
  samples: number
  tracked: number
  baselineError?: number
  adjustedError?: number
  accuracy?: {
    count: number
    meanAbsoluteDays: number
    withinTwoDays: number
    radiusDays?: number
    ranges: number
    inside: number
  }
}

type Observation = {
  project: string
  scope: string
  at: number
  expected: string
  issued?: string
  radiusDays?: number
  completed?: number
}

async function opaque(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}

// Only score dates actually frozen by an earlier worker run. Older baselines
// without an issued forecast remain usable for fitting, never for accuracy.
function accuracyOf(completed: Observation[]): Calibration['accuracy'] {
  const misses: number[] = []
  let ranges = 0,
    inside = 0
  for (const o of completed) {
    if (!o.issued || !o.completed) continue
    const error = Math.abs(Date.parse(dateKey(new Date(o.completed))) - Date.parse(o.issued)) / 86400000
    misses.push(error)
    if (o.radiusDays !== undefined) {
      ranges++
      // Ranges stop at the 90-day horizon and never start before capture.
      if (error <= o.radiusDays && dateKey(new Date(o.completed)) <= moveDay(dateKey(new Date(o.at)), 89))
        inside++
    }
  }
  const count = misses.length
  if (!count) return
  misses.sort((a, b) => a - b)
  return {
    count,
    meanAbsoluteDays: misses.reduce((sum, n) => sum + n, 0) / count,
    withinTwoDays: misses.filter((n) => n <= 2).length,
    ranges,
    inside,
    ...(count >= 10 ? { radiusDays: misses[Math.ceil(count * 0.8) - 1] } : {}),
  }
}

export function estimateVersion(c?: Calibration) {
  return JSON.stringify([c?.days ?? 0, c?.accuracy?.radiusDays ?? null])
}

// Validate a conservative median correction on later projects held out from fitting.
export function calibrate(observations: Observation[]): Calibration {
  const completed = observations
    .filter((o) => o.completed)
    .sort((a, b) => a.completed! - b.completed!)
    .slice(-60)
  const errors = completed.map(
    (o) => (Date.parse(dateKey(new Date(o.completed!))) - Date.parse(o.expected)) / 86400000,
  )
  const samples = errors.length
  const accuracy = accuracyOf(completed)
  const neutral = {
    days: 0,
    samples,
    tracked: observations.filter((o) => !o.completed).length,
    ...(accuracy ? { accuracy } : {}),
  }
  if (samples < 5) return neutral
  const cut = Math.floor(samples * 0.6)
  if (completed[cut - 1].completed === completed[cut].completed) return neutral
  const fit = errors.slice(0, cut).sort((a, b) => a - b)
  const median = (fit[Math.floor((cut - 1) / 2)] + fit[Math.floor(cut / 2)]) / 2
  const candidate = Math.sign(median) * Math.min(3, Math.round(Math.abs(median) * 0.5))
  const validation = errors.slice(cut)
  const mae = (offset: number) =>
    validation.reduce((sum, e) => sum + Math.abs(e - offset), 0) / validation.length
  const baselineError = mae(0)
  const days = mae(candidate) < baselineError ? candidate : 0
  return { ...neutral, days, baselineError, adjustedError: mae(days) }
}

// Private worker state. Freeze the first unadjusted forecast for a stable scope.
// Repeated checks are observations of the same project, never additional votes.
export async function observeDelivery(
  items: RecordItem[],
  today: string,
  now: number,
  previous: Observation[] = [],
) {
  const history = new Map(previous.map((o) => [o.project, o]))
  const byProject = new Map<string, RecordItem[]>()
  for (const task of items) {
    if (task.kind !== 'issue' || !task.projectId) continue
    if (!byProject.has(task.projectId)) byProject.set(task.projectId, [])
    byProject.get(task.projectId)!.push(task)
  }
  const observations: Observation[] = []
  const cutoff = now - 180 * 86400000
  for (const row of items) {
    if (row.kind !== 'project' || row.status === 'Canceled' || !row.target) continue
    const tasks = byProject.get(row.id) ?? []
    const project = await opaque(['project', row.id])
    const old = history.get(project)
    if (!old && (!active(row) || row.target <= today || row.target > moveDay(today, 28))) continue
    const scoped = tasks.filter(
      (t) =>
        t.status !== 'Canceled' &&
        !(t.status === 'Backlog' && !t.target) &&
        t.start <= row.target &&
        t.target <= row.target,
    )
    const scope = await opaque([row.target, row.start, scoped.map((t) => t.id).sort()])
    if (old && old.scope === scope && old.at >= cutoff) {
      if (row.status === 'Completed') {
        const at = row.completedAt
        if (
          at &&
          at > old.at &&
          at <= now &&
          (!old.completed || at === old.completed) &&
          scoped.every((t) => t.status === 'Completed' && t.completedAt && t.completedAt <= at)
        )
          observations.push({ ...old, completed: at })
        continue
      }
      if (!old.completed) {
        observations.push(old)
        continue
      }
    }
    if (!active(row) || row.target <= today || row.target > moveDay(today, 28)) continue
    const { projected, needed } = measureDelivery(row, tasks, today)
    if (projected && needed && needed >= 4)
      observations.push({ project, scope, at: now, expected: projected })
  }
  const retained = observations.sort((a, b) => b.at - a.at).slice(0, 1000)
  const calibration = calibrate(retained)
  for (const o of retained) {
    if (o.completed || o.at !== now || history.get(o.project) === o) continue
    const issued = moveDay(o.expected, calibration.days)
    if (issued > moveDay(today, 89)) continue
    o.issued = issued
    if (calibration.accuracy?.radiusDays !== undefined) o.radiusDays = calibration.accuracy.radiusDays
  }
  return { observations: retained, calibration }
}
