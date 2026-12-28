import type { Claim } from '../knowledge.ts'
import type { Handoff } from './briefingSignals.ts'
import type { Calibration } from '../../delivery/calibration.ts'

export async function calibrationFor(
  endpoint: string,
  signal?: AbortSignal,
): Promise<Calibration | undefined> {
  if (!/\/(personal|ic)$/.test(endpoint)) return
  try {
    const response = await fetch(endpoint + '/action-outcomes', { cache: 'no-store', signal })
    if (!response.ok) return
    const { calibration: c, checkedAt } = await response.json()
    if (
      !c ||
      !Number.isSafeInteger(checkedAt) ||
      Date.now() - checkedAt > 86400000 ||
      checkedAt > Date.now() + 60000 ||
      !Number.isInteger(c.days) ||
      Math.abs(c.days) > 3 ||
      !Number.isInteger(c.samples) ||
      c.samples < 0 ||
      !Number.isInteger(c.tracked) ||
      c.tracked < 0 ||
      (c.days && c.samples < 5)
    )
      return
    const a = c.accuracy
    if (
      a !== undefined &&
      (!a ||
        !Number.isInteger(a.count) ||
        a.count < 1 ||
        a.count > c.samples ||
        a.count > 60 ||
        !Number.isFinite(a.meanAbsoluteDays) ||
        a.meanAbsoluteDays < 0 ||
        ![a.withinTwoDays, a.ranges, a.inside].every((n) => Number.isInteger(n) && n >= 0 && n <= a.count) ||
        a.inside > a.ranges ||
        (a.radiusDays !== undefined &&
          (a.count < 10 || !Number.isInteger(a.radiusDays) || a.radiusDays < 0 || a.radiusDays > 180)))
    )
      return
    return c
  } catch {
    signal?.throwIfAborted()
  }
}

export type BriefingInputs = {
  calibration?: Calibration
  claims: Claim[]
  changes: Handoff[]
  missing: string[]
}
async function read<T>(endpoint: string, path: string, signal: AbortSignal): Promise<T[]> {
  const response = await fetch(endpoint + path, { cache: 'no-store', signal })
  if (!response.ok) throw Error()
  const rows = await response.json()
  if (!Array.isArray(rows)) throw Error()
  return rows
}

export async function briefingInputs(endpoint: string, signal: AbortSignal): Promise<BriefingInputs> {
  const [graph, history, learning] = await Promise.allSettled([
    /\/(personal|ic)$/.test(endpoint)
      ? read<Claim>(endpoint, '/ai-sync/knowledge/timeline', signal)
      : Promise.resolve([]),
    read<Handoff>(endpoint, '/ownership-changes', signal),
    calibrationFor(endpoint, signal),
  ])

  const missing = []
  if (graph.status === 'rejected') missing.push('graph evidence')
  if (history.status === 'rejected') missing.push('ownership history')
  return {
    calibration: learning.status === 'fulfilled' ? learning.value : undefined,
    claims: graph.status === 'fulfilled' ? graph.value : [],
    changes: history.status === 'fulfilled' ? history.value : [],
    missing,
  }
}
