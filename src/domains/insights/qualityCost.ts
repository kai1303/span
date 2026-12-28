import { moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { catalog } from '../operations/catalog.ts'
import { dora } from '../operations/dora.ts'
import { reportable } from './privacy.ts'
import { isRepair, type Investment } from './investment.ts'
import type { InsightRange } from './view.ts'

export function qualityCost(items: RecordItem[], range: InsightRange, allocation: Investment, now: number) {
  const ops = catalog(reportable(items), now)
  function period(from: string, key: 'current' | 'previous') {
    const { evidence } = dora(ops, from, range.days)
    const start = +new Date(from + 'T00:00')
    const end = +new Date(moveDay(from, range.days) + 'T00:00')
    const incidents = ops.incidents.filter(
      ({ incident: i }) => i.environment === 'Production' && i.at <= now && i.at >= start && i.at < end,
    )
    const times = incidents.flatMap(({ incident: i }) =>
      i.resolvedAt == null || i.resolvedAt > now ? [] : [i.resolvedAt - i.at],
    )
    const tasks = allocation[key].length
    const repairs = allocation.groups.filter((g) => isRepair(g.label)).flatMap((g) => g[key])
    const unclassified = allocation.groups.find((g) => g.label === 'Unclassified')![key].length
    return {
      repairs,
      tasks,
      unclassified,
      repairShare: tasks > unclassified ? (100 * repairs.length) / tasks : undefined,
      deployments: evidence.length,
      rollbacks: evidence.filter((e) => e.row.deployment.outcome === 'Rolled back').map((e) => e.row),
      rework: evidence.filter((e) => e.rework).map((e) => e.row),
      incidents,
      open: incidents.length - times.length,
      elapsed: times.length ? times.reduce((sum, t) => sum + t, 0) : undefined,
    }
  }
  return {
    ops,
    names: new Map([...ops.byId].map(([key, item]) => [key, item.title])),
    current: period(range.from, 'current'),
    previous: period(moveDay(range.from, -range.days), 'previous'),
  }
}
