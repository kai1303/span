import { stages } from './model.ts'
import { compact, ratio, repaired, firstPass, roles, type SessionMetric } from './metrics.ts'
import { modelLabel } from './modelTrends.ts'

export const trafficMeasures = ['Calls', 'Tokens', 'Time'] as const
export type TrafficMeasure = (typeof trafficMeasures)[number]
export const trafficOrder = [
  stages.map((s) => s.name),
  [],
  ['Minimal', 'Low', 'Medium', 'High', 'Extra high'],
  ['Passed', 'Recovered', 'Failed', 'Open', 'Cancelled', 'Unknown'],
]
const valid = (v?: number | null): v is number => v != null && Number.isSafeInteger(v) && v >= 0

function outcome(row: SessionMetric) {
  if (row.stage === 'failed') return 'Failed'
  if (row.stage === 'cancelled') return 'Cancelled'
  const pass = firstPass(row)
  if (pass != null) return pass ? 'Passed' : 'Recovered'
  return row.stage === 'review' || row.stage === 'approved' ? 'Unknown' : 'Open'
}

function stepsFor(call: SessionMetric['usage'][number], result: string) {
  const effort = call.effort || 'unknown'
  return [
    stages[roles.indexOf(call.role)]?.name ?? 'Unknown',
    call.model ? modelLabel(call.model) : 'Unknown',
    effort === 'xhigh' ? 'Extra high' : effort.charAt(0).toUpperCase() + effort.slice(1),
    result,
  ]
}

type Measurement = { row: SessionMetric; receipts: SessionMetric['usage']; retry: boolean }
export function routeSummary(path: Measurement[], showTokens = true) {
  const sessions = new Set(path.map((p) => p.row))
  if (!sessions.size) return 'No matching sessions'
  const retried = new Set(path.filter((p) => p.retry).map((p) => p.row))
  const failed = [...sessions].filter((row) => row.stage === 'failed').length
  // The same invocation may span several timed visits. Charge its tokens only once.
  const receipts = [...new Set(path.flatMap((p) => p.receipts))]
  const known = receipts.filter((r) => valid(r.tokens))
  const partial = known.length < receipts.length || known.some((r) => r.complete === false)
  const total = known.reduce((n, r) => n + r.tokens!, 0)
  const unit = sessions.size === 1 ? ' session' : ' sessions'
  const tokens = !known.length
    ? 'Tokens unavailable'
    : compact(total) + ' tokens' + (partial ? ' (partial)' : '')
  return [
    sessions.size + unit,
    ratio(retried.size, sessions.size) + '% with retries',
    failed + ' failed',
    ...(showTokens ? [tokens] : []),
  ].join(' · ')
}

export function modelTraffic(
  rows: SessionMetric[],
  measure: TrafficMeasure,
  role?: SessionMetric['turns'][number]['role'],
) {
  const routes: (Measurement & { steps: string[]; weight: number })[] = []
  let missing = 0
  let mixed = 0
  let unlinked = 0
  for (const row of rows) {
    const result = outcome(row)
    const linked = row.turns.map(() => [] as SessionMetric['usage'])
    for (const call of row.usage) {
      const index = call.visit
      if (index != null && row.turns[index]?.role === call.role) linked[index].push(call)
      else if (measure === 'Time' && (!role || role === call.role)) unlinked++
      if (measure === 'Time' || (role && call.role !== role)) continue
      if (measure === 'Tokens' && (!valid(call.tokens) || call.complete === false)) {
        missing++
        continue
      }
      const weight = measure === 'Calls' ? 1 : call.tokens!
      if (weight > 0)
        routes.push({
          row,
          steps: stepsFor(call, result),
          weight,
          receipts: [call],
          retry: index != null && row.turns[index]?.role === call.role && repaired(row, row.turns[index]),
        })
    }
    // Clocks belong to visits. A visit covering different routes cannot be split reliably.
    row.turns.forEach((visit, index) => {
      if (visit.automated || (role && role !== visit.role)) return
      // Charge calls and tokens once. Attribute elapsed work to the same model.
      const calls = linked[visit.implementationVisit ?? index] ?? []
      if (!calls.length) {
        missing++
        return
      }
      if (measure !== 'Time') return
      if (!valid(visit.elapsedMs)) {
        missing++
        return
      }
      if (calls.some((c) => c.model !== calls[0].model || c.effort !== calls[0].effort)) {
        mixed += visit.elapsedMs
        return
      }
      if (visit.elapsedMs > 0)
        routes.push({
          row,
          steps: stepsFor({ ...calls[0], role: visit.role }, result),
          weight: visit.elapsedMs,
          receipts: calls,
          retry: repaired(row, visit),
        })
    })
  }
  return { routes, missing, mixed, unlinked }
}
