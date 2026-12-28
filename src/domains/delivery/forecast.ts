import { dateKey, moveDay, parseDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import type { Calibration } from './calibration.ts'
import { active } from './policy.ts'

export type FinishRange = { earliest: string; latest: string }
export type DeliveryForecast = {
  from: string
  through: string
  adjustment?: number
  priorWeek: number
  recentWeek: number
  remaining: number
  target: string
} & (
  | { kind: 'stall' }
  | { kind: 'delay'; projected?: string; historicalRange?: FinishRange; slipDays?: number; scopeGap: number }
)

// Only stable project links and actual completion times count. The caller supplies visible records.
export function inScope(task: RecordItem, target: string) {
  return (
    active(task) &&
    !(task.status === 'Backlog' && !task.target) &&
    (!target || (task.start <= target && task.target <= target))
  )
}

export function measureDelivery(
  project: RecordItem,
  visible: RecordItem[],
  today: string,
  calibration?: Calibration,
) {
  const { target, start } = project
  const from = moveDay(today, -14)
  const split = moveDay(today, -7)
  const days = new Set<string>()
  let priorWeek = 0,
    recentWeek = 0,
    remaining = 0,
    resumed = false
  for (const task of visible) {
    if (task.kind !== 'issue' || task.projectId !== project.id) continue
    if (active(task)) {
      if (inScope(task, target)) remaining++
    } else if (task.status === 'Completed' && task.completedAt && Number.isFinite(task.completedAt)) {
      const day = dateKey(new Date(task.completedAt))
      if (day === today) resumed = true
      if (day < from || day >= today) continue
      days.add(day)
      if (day < split) priorWeek++
      else recentWeek++
    }
  }
  const finished = priorWeek + recentWeek
  const basis = { from, through: moveDay(today, -1), priorWeek, recentWeek, remaining, target }
  const established = (!start || start <= from) && priorWeek > 0 && finished >= 4 && days.size >= 3
  const stalled = established && !recentWeek && !resumed && remaining >= 2
  const raw = established && recentWeek ? Math.ceil((remaining * 14) / finished) : undefined
  // Fit and apply the correction only on the same range of measured forecasts.
  const adjustment = raw !== undefined && raw >= 4 && raw <= 90 ? (calibration?.days ?? 0) : 0
  const needed = raw === undefined ? undefined : raw + adjustment
  const projected = needed !== undefined && needed <= 90 ? moveDay(today, Math.max(0, needed - 1)) : undefined
  const radius = calibration?.accuracy?.radiusDays
  const historicalRange =
    projected && raw !== undefined && raw >= 4 && raw <= 90 && radius !== undefined
      ? {
          earliest: moveDay(today, Math.max(0, needed! - 1 - radius)),
          latest: moveDay(today, Math.min(89, needed! - 1 + radius)),
        }
      : undefined
  return { basis, established, stalled, needed, projected, adjustment, historicalRange }
}

export function deliveryPace(
  project: RecordItem,
  visible: RecordItem[],
  today: string,
  calibration?: Calibration,
): DeliveryForecast | 'on pace' | undefined {
  const { target } = project
  if (
    project.kind !== 'project' ||
    !active(project) ||
    !target ||
    target <= today ||
    target > moveDay(today, 28) ||
    dateKey(parseDay(target)) !== target
  )
    return
  const { basis, established, stalled, needed, projected, adjustment, historicalRange } = measureDelivery(
    project,
    visible,
    today,
    calibration,
  )
  if (!established) return
  const { remaining, priorWeek, recentWeek } = basis
  if (!remaining) return 'on pace'
  if (stalled && target <= moveDay(today, 14)) return { ...basis, kind: 'stall' }
  if (needed === undefined) return
  const finished = priorWeek + recentWeek
  // Count both endpoints. UTC differences between calendar keys avoid DST.
  const available = (Date.parse(target) - Date.parse(today)) / 86400000 + 1
  if (needed <= available) return 'on pace'
  return {
    ...basis,
    kind: 'delay',
    ...(historicalRange ? { historicalRange } : {}),
    ...(adjustment ? { adjustment } : {}),
    scopeGap: remaining - Math.floor((finished * Math.max(0, available - adjustment)) / 14),
    // Avoid extrapolating a fortnight of evidence into a precise long-range date.
    ...(projected ? { projected, slipDays: needed - available } : {}),
  }
}

export function deliveryForecast(
  project: RecordItem,
  visible: RecordItem[],
  today: string,
  calibration?: Calibration,
) {
  const pace = deliveryPace(project, visible, today, calibration)
  return pace === 'on pace' ? undefined : pace
}

export function forecastSummary(f: DeliveryForecast) {
  if (f.kind === 'stall')
    return 'No tasks finished in the last seven full days. Check for blockers before estimating a finish date.'
  return (
    'At the last 14 days’ pace, ' +
    f.scopeGap +
    (f.scopeGap === 1 ? ' task may' : ' tasks may') +
    ' remain at the deadline. This assumes similar task sizes and unchanged scope.'
  )
}
