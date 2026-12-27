import type { RecordItem } from '../../workspace.ts'
const day = 86400000
const stamp = (date: string) => Date.parse(date + 'T00:00:00Z')

/** All positions use inclusive local calendar dates independent of DST or device timezone. */
export function roadmap(items: RecordItem[], today: string, windowDays?: number, offset = 0) {
  const projects = items.filter((i) => i.kind === 'project' && i.status !== 'Canceled')
  const undated = projects.filter((p) => !p.start && !p.target)
  const dated = projects
    .filter((p) => p.start || p.target)
    .map((project) => ({
      project,
      start: stamp(project.start || project.target),
      end: stamp(project.target || project.start),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const now = stamp(today)
  const from = windowDays ? now + offset * windowDays * day : Math.min(now, ...dated.map((r) => r.start))
  const to = windowDays
    ? from + day * (windowDays - 1)
    : Math.max(from + day * 13, now, ...dated.map((r) => r.end))
  const span = to - from + day
  const pct = (v: number) => (100 * (v - from)) / span
  const ticks = Array.from({ length: 5 }, (_, i) => from + Math.round(((to - from) * i) / 4 / day) * day)
  const lanes = dated
    .filter((r) => r.end >= from && r.start <= to)
    .map(({ project, start, end }) => ({
      project,
      clippedStart: start < from,
      clippedEnd: end > to,
      left: pct(Math.max(start, from)),
      width: (100 * (Math.min(to, end) - Math.max(start, from) + day)) / span,
    }))
  return { from, to, ticks, lanes, undated, marker: pct(now + day / 2) }
}

export type Plan = ReturnType<typeof roadmap>
export type Lane = Plan['lanes'][number]

export function dayPosition({ from, to }: Plan, date: string) {
  const value = stamp(date)
  if (!Number.isFinite(value) || value < from || value > to) return undefined
  return (100 * (value - from + day / 2)) / (to - from + day)
}
