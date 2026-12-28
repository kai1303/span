import { moveDay } from '../../../design-system/dates.ts'
import { dayCount } from '../../insights/view.ts'
import { shortDay } from '../../insights/activitySeries.ts'
import type { RecordItem } from '../../../workspace.ts'
import type { Range, teamActivity } from './contributions.ts'
import { pullSource, type Evidence } from './evidence.ts'

// Exact, equal-length bins make the reference line comparable to every bar.
export function activityTrend(
  period: Range,
  current: Evidence[],
  previous: Evidence[],
  away: RecordItem['daysOff'] = [],
) {
  const days = dayCount(period.from, period.through)
  const width = days === 90 ? 5 : 1
  const data = Array.from({ length: days / width }, (_, index) => {
    const from = moveDay(period.from, index * width),
      through = moveDay(from, width - 1)
    return {
      label: width === 1 ? shortDay(from) : shortDay(from) + ' – ' + shortDay(through),
      values: { count: 0 },
      rows: [] as Evidence[],
    }
  })
  for (const row of current) {
    const bin = data[Math.floor((dayCount(period.from, row.day) - 1) / width)]
    if (bin) {
      bin.values.count++
      bin.rows.push(row)
    }
  }
  const daysOff = Array.from({ length: days }, (_, i) => moveDay(period.from, i)).filter((day) =>
    away.some((a) => a.start <= day && day <= a.end),
  )
  return { data, daysOff, width, baseline: previous.length / data.length }
}

type MemberSeries = { name: string; rows: Evidence[] }
export function collaborationPlot({ people, repos, reviewPairs }: ReturnType<typeof teamActivity>) {
  const points = new Map<string, { key: string; x: number; y: number; members: MemberSeries[] }>()
  for (const p of people) {
    const authored = repos.flatMap((r) => r.cells.find((c) => c.person.id === p.id)?.rows ?? [])
    const reviewed = reviewPairs.filter(({ user }) => user.id === p.githubId)
    const x = authored.length,
      y = reviewed.length
    if (!x && !y) continue
    const key = x + ',' + y
    const point = points.get(key) ?? { key, x, y, members: [] }
    const rows = [
      ...authored.map((pr) => pullSource(pr)),
      ...reviewed.map(({ pr, at }) => pullSource(pr, at, true)),
    ]
    point.members.push({ name: p.title, rows })
    points.set(key, point)
  }
  return [...points.values()].map((p) => {
    const label = p.members.map((m) => m.name).join(', ')
    const text =
      p.members.length > 1
        ? String(p.members.length)
        : label
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join('')
            .toUpperCase()
    return { ...p, label, text, size: 1 }
  })
}
