import { releaseMatcher } from './releaseLink.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { reportable } from './privacy.ts'
import { hour, ref, type FlowTask, type Journey, type RepoPull, type Transitions } from './flowTypes.ts'
import { repositoryName, median } from '../workspace/github.ts'
import type { InsightRange } from './view.ts'

function taskHistory(row: RecordItem, history: Transitions, now: number): FlowTask {
  const raw = Object.hasOwn(history, row.id) ? history[row.id] : []
  const events = raw.filter(([at]) => at <= now)
  const last = events.at(-1)
  const known = last?.[1] === row.status
  const opened = events[0]?.[0]
  const started = events.find(([, status]) => status === 'In Progress')?.[0]
  const age = known && last && row.status === 'In Progress' ? now - last[0] : undefined
  const cycle =
    known && started != null && row.status === 'Completed' && row.completedAt && row.completedAt >= started
      ? row.completedAt - started
      : undefined
  const reopens = events.filter(
    ([, s], i) => i > 0 && events[i - 1][1] === 'Completed' && s !== 'Canceled',
  ).length
  return { row, events, opened, started, age, cycle, reopens }
}

function releasesByPull(safe: RecordItem[], pulls: RepoPull[], now: number) {
  const services = new Map(
    safe
      .filter((r) => r.kind === 'service' && r.status !== 'Canceled' && r.service)
      .map((r) => [r.id, r.service!]),
  )
  const match = releaseMatcher(pulls)
  const releases = new Map<string, RecordItem>()
  const teams = new Map<string, Set<string>>()
  for (const s of services.values()) {
    const repo = repositoryName(s.repository ?? '').toLowerCase()
    if (repo) {
      const names = teams.get(repo) ?? new Set<string>()
      names.add(s.teamName)
      teams.set(repo, names)
    }
  }
  for (const row of safe) {
    const d = row.deployment
    if (
      !d ||
      row.kind !== 'deployment' ||
      row.status === 'Canceled' ||
      d.environment !== 'Production' ||
      d.outcome !== 'Deployed' ||
      d.at > now
    )
      continue
    const { pull } = match(d, services.get(d.serviceId)?.repository)
    if (!pull) continue
    const key = ref(pull)
    if ((releases.get(key)?.deployment?.at ?? Infinity) > d.at) releases.set(key, row)
  }
  return { releases, teams }
}
const gap = (a: number | null, b: number | null) =>
  a != null && b != null && b >= a ? (b - a) * 1000 : undefined
export function middle(rows: Journey[], key: 'pickup' | 'review' | 'merge' | 'deploy' | 'lead') {
  return median(rows.flatMap((j) => (j[key] === undefined ? [] : [j[key]])))
}
export function flowData(
  items: RecordItem[],
  history: Transitions,
  pulls: RepoPull[],
  range: InsightRange,
  now: number,
  project = '',
  owner = '',
  repo = '',
) {
  const safe = reportable(items)
  const live = range.to === dateKey(new Date(now))
  const inPeriod = (at: number, from = range.from, to = range.to) => {
    const day = dateKey(new Date(at))
    return at <= now && day >= from && day <= to
  }
  const tasks = safe
    .filter(
      (r) =>
        r.kind === 'issue' &&
        r.status !== 'Canceled' &&
        (!project || r.projectId === project) &&
        (!owner || (r.owner || 'unassigned') === owner),
    )
    .map((row) => taskHistory(row, history, now))
  const links = new Map<string, FlowTask[]>()
  for (const t of tasks)
    for (const key of new Set(t.row.labels?.map((x) => x.trim().toLowerCase()))) {
      const rows = links.get(key) ?? []
      rows.push(t)
      links.set(key, rows)
    }
  const { releases, teams } = releasesByPull(safe, pulls, now)
  const journeys: Journey[] = []
  for (const pr of pulls) {
    if ((repo && repo !== pr.repo) || pr.created * 1000 > now) continue
    const id = ref(pr)
    const matches = links.get(id.toLowerCase()) ?? []
    if ((project || owner) && !matches.length) continue
    const release = releases.get(id)
    const deployed = release?.deployment?.at
    const opened = matches.length === 1 ? matches[0].opened : undefined
    const names = teams.get(pr.repo.toLowerCase())
    const team = names?.size === 1 ? [...names][0] : undefined
    journeys.push({
      id,
      pr,
      tasks: matches,
      team,
      release,
      pickup: gap(pr.requested, pr.first),
      review: gap(pr.first, pr.approved),
      merge: gap(pr.approved, pr.merged),
      deploy: deployed != null && pr.merged != null ? deployed - pr.merged * 1000 : undefined,
      lead: deployed != null && opened != null && opened <= pr.created * 1000 ? deployed - opened : undefined,
      pending: pr.pending != null && pr.pending * 1000 <= now ? now - pr.pending * 1000 : undefined,
    })
  }
  const merged = journeys.filter((j) => j.pr.merged != null && inPeriod(j.pr.merged * 1000))
  const priorStart = moveDay(range.from, -range.days)
  const priorEnd = moveDay(range.from, -1)
  const prior = journeys.filter(
    (j) => j.pr.merged != null && inPeriod(j.pr.merged * 1000, priorStart, priorEnd),
  )
  const waiting = live
    ? journeys
        .filter((j) => j.pr.waiting && !j.pr.draft && j.pr.merged == null)
        .sort((a, b) => (b.pending ?? -1) - (a.pending ?? -1))
    : []
  const blocked = live
    ? tasks.filter(
        (t) =>
          t.row.status !== 'Completed' &&
          t.row.labels?.some((label) => label.trim().toLowerCase() === 'blocked'),
      )
    : []
  const wip = live
    ? tasks.filter((t) => t.row.status === 'In Progress').sort((a, b) => (b.age ?? -1) - (a.age ?? -1))
    : []
  const done = tasks.filter(
    (t) => t.row.status === 'Completed' && t.row.completedAt && inPeriod(t.row.completedAt),
  )
  const previousDone = tasks.filter(
    (t) =>
      t.row.status === 'Completed' && t.row.completedAt && inPeriod(t.row.completedAt, priorStart, priorEnd),
  )
  const rework = merged.filter((j) => !j.pr.partial && j.pr.changes > 0)
  const reviewed = merged.filter((j) => !j.pr.partial && j.pr.first != null)
  const aged = wip.filter((t) => t.age != null && t.age >= 7 * 24 * hour)
  return { merged, prior, waiting, wip, done, previousDone, rework, reviewed, aged, blocked, live }
}
export type FlowData = ReturnType<typeof flowData>
