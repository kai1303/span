import {
  planningTests,
  nextAction,
  shortName,
  ticketLabel,
  visitActivity,
  visitTurns,
  type Visit,
} from './model.ts'

const groups = ['Needs you', 'Running', 'Today', 'Yesterday', 'Earlier']

export function conversationRows(visits: Visit[], now: number, query: string) {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const term = query.trim().toLowerCase()
  return visits
    .filter(
      ({ run, stage, caption, status }) =>
        !term ||
        [run.title, stage.name, caption, status, ticketLabel(run.task), shortName(run.path), run.id].some(
          (item) => item?.toLowerCase().includes(term),
        ),
    )
    .map((visit) => {
      const { run, current } = visit
      const turn = visitTurns(visit).at(-1)
      const time = turn ? turn.started + (turn.elapsedMs ?? 0) : run.created
      const group =
        current && nextAction(run)
          ? 0
          : visitActivity(visit) === 'working' || (current && planningTests(run))
            ? 1
            : time >= today.getTime()
              ? 2
              : time >= yesterday.getTime()
                ? 3
                : 4
      return { visit, time, group, heading: groups[group] }
    })
    .sort((a, b) => a.group - b.group || b.time - a.time || b.visit.order - a.visit.order)
}

export function conversationAge(time: number, now: number) {
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return minutes + 'm'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h'
  return Math.floor(minutes / 1440) + 'd'
}

// Group only the visible rows in one section. Filtering, pagination and the
// individual visit IDs used for keyboard navigation still work independently.
export function groupedConversations(rows: ReturnType<typeof conversationRows>) {
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const id = row.visit.run.id
    const group = groups.get(id) ?? []
    if (row.visit.index === 1 && planningTests(row.visit.run)) group.unshift(row)
    else group.push(row)
    groups.set(id, group)
  }
  return Array.from(groups.values())
}

// Stage search still matches historical visits, but opens the task at the live handoff.
export function taskRows(visits: Visit[], now: number, query: string) {
  const matches = new Set(conversationRows(visits, now, query).map(({ visit }) => visit.run.id))
  const rows = new Map<string, Visit>()
  for (const visit of visits) {
    if (!visit.current || !matches.has(visit.run.id)) continue
    const previous = rows.get(visit.run.id)
    if (!previous || visitActivity(previous) !== 'working') rows.set(visit.run.id, visit)
  }
  return conversationRows([...rows.values()], now, '')
    .map((row) => ({
      ...row,
      time: (row.visit.run.turns ?? []).reduce(
        (time, t) => Math.max(time, t.started + (t.elapsedMs ?? 0)),
        row.time,
      ),
    }))
    .sort((a, b) => a.group - b.group || b.time - a.time)
}
