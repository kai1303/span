import { median } from '../workspace/github.ts'
import { middle, type FlowData } from './flowData.ts'
import type { Journey } from './flowTypes.ts'
import { hour } from './flowTypes.ts'
import type { InsightRange } from './view.ts'

function stats(rows: Journey[]) {
  const measurements = (['pickup', 'review', 'merge', 'deploy', 'lead'] as const).map((key) => {
    const value = middle(rows, key)
    return [
      key,
      {
        medianHours: value == null ? null : +(value / hour).toFixed(2),
        count: rows.filter((j) => j[key] != null).length,
      },
    ]
  })
  const reviewed = rows.filter((j) => j.pr.first != null && !j.pr.partial)
  return {
    merged: rows.length,
    reviewed: reviewed.length,
    changesRequested: reviewed.filter((j) => j.pr.changes > 0).length,
    ...Object.fromEntries(measurements),
  }
}
export function flowRequest(data: FlowData, range: InsightRange, stale: boolean) {
  const cycles = data.done.flatMap((t) => (t.cycle == null ? [] : [t.cycle / hour]))
  return {
    question:
      'Investigate delivery flow. Use only these aggregate measurements. Identify one bottleneck supported by counts and timings, separate observations from hypotheses, and explain sample or missing-data limits. Suggest one reversible team experiment, a metric and a date to check it. Avoid individual performance judgments. Pickup is request to first human review, review is first review to approval, merge is approval to merge, deploy is merge to production, lead is first task observation to production. Hours are elapsed. Keep the response under 180 words.',
    context: {
      from: range.from,
      to: range.to,
      days: range.days,
      githubStale: stale,
      current: stats(data.merged),
      previous: stats(data.prior),
      completedTasks: data.done.length,
      timedTasks: cycles.length,
      medianCycleHours: median(cycles),
      live: data.live
        ? {
            markedBlocked: data.blocked.length,
            inProgress: data.wip.length,
            knownAges: data.wip.filter((t) => t.age != null).length,
            agedSevenDays: data.aged.length,
            waiting: stale ? null : data.waiting.length,
            pendingOver24Hours: stale
              ? null
              : data.waiting.filter((j) => j.pending != null && j.pending >= 24 * hour).length,
          }
        : null,
    },
  }
}
