import { moveDay, parseDay } from '../../design-system/dates.ts'
import { reportable } from '../insights/privacy.ts'
import { timestamp } from '../operations/domain.ts'
import type { ContributorWork } from './contributor.ts'
import { ciStatus, taskChanges, type EngineeringIndex } from './engineering.ts'
import { waitingOn } from './personalPulls.ts'

function section(heading: string, titles: string[]) {
  const lines = titles.map((s) => '- ' + s.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]<>~]/g, '\\$&'))
  return ['## ' + heading, '', ...lines].join('\n')
}

export function standupDraft(
  work: ContributorWork,
  today: string,
  now = +new Date(today + 'T23:59:59.999'),
  index: EngineeringIndex = new Map(),
) {
  const items = reportable(work.items)
  const visible = new Set(items.map((r) => r.id))
  const previous = items.reduce(
    (last, r) =>
      r.kind === 'document' && r.status !== 'Canceled' && r.standupThrough && r.standupThrough <= now
        ? Math.max(last, r.standupThrough)
        : last,
    0,
  )
  const yesterday = moveDay(today, -1)
  let start = yesterday
  while ([0, 6].includes(parseDay(start).getDay())) start = moveDay(start, -1)
  const since = previous || +new Date(start + 'T00:00:00') - 1
  const recent = (at?: number | null) => at != null && at > since && at <= now
  const done = items
    .filter((r) => r.kind === 'issue' && r.status === 'Completed' && recent(r.completedAt))
    .sort((a, b) => b.completedAt! - a.completedAt!)
  const waiting = waitingOn(items)
  const blocked = new Set(waiting.map((r) => r.id))
  const plan = work.queue
    .map(({ r }) => r)
    .filter(
      (r) =>
        visible.has(r.id) &&
        !blocked.has(r.id) &&
        (r.status === 'In Progress' || r.focusDate === today || (r.target && r.target <= today)),
    )
  const due = work.commitments.filter((r) => visible.has(r.id) && r.target && r.target <= today)
  const risks = work.risks.filter((r) => visible.has(r.id) && !blocked.has(r.id))
  const linked = new Set(items.flatMap((r) => taskChanges(r, index).map((c) => c.key.toLowerCase())))
  const activity: string[] = [],
    pending: string[] = []
  for (const c of index.values()) {
    const p = c.flow,
      a = c.activity
    const mine = a?.mine || c.personal?.mine
    if (mine && p && recent(p.created * 1000)) activity.push('Opened ' + c.key)
    if (mine && p?.merged && recent(p.merged * 1000)) activity.push('Merged ' + c.key)
    if (a?.reviewed.some((at) => recent(at * 1000))) activity.push('Reviewed ' + c.key)
    if (!mine && !linked.has(c.key.toLowerCase())) continue
    for (const d of c.deployments) {
      const event = d.deployment!
      if (visible.has(d.id) && event.environment === 'Production' && recent(event.at))
        activity.push(c.key + ' · Production · ' + event.outcome + ' · ' + d.title)
    }
    if (p?.merged || !mine) continue
    const status = [
      ciStatus(c) === 'Checks failed' ? 'Checks failed' : '',
      (a?.decision ?? c.personal?.decision) === 'CHANGES_REQUESTED' ? 'Changes requested' : '',
      c.personal?.requests || p?.waiting ? 'Awaiting review' : '',
    ].filter(Boolean)
    if (status.length) pending.push(c.key + ' · ' + status.join(' · '))
  }
  const heading = previous
    ? 'Completed since ' + timestamp(previous)
    : start === yesterday
      ? 'Completed since yesterday'
      : 'Completed since ' + start
  return {
    title: 'Standup · ' + today,
    standupThrough: now,
    body: [
      section(
        heading,
        done.map((r) => r.title),
      ),
      ...(activity.length ? [section('Engineering activity', activity)] : []),
      section(
        'In progress or due',
        [...plan, ...due].map((r) => r.title),
      ),
      ...(pending.length || waiting.length
        ? [section('Blockers and follow-ups', [...waiting.map((r) => r.title), ...pending])]
        : []),
      section(
        'Project risks to review',
        risks.map((r) => r.title),
      ),
    ].join('\n\n'),
  }
}
