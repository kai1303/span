import { dateKey } from '../../../design-system/dates.ts'
import type { RecordItem } from '../../../workspace.ts'
import { reportable } from '../../insights/privacy.ts'
import type { EngineeringIndex } from '../engineering.ts'

export const categories = ['Delivery', 'Review', 'Incident', 'Mentoring', 'Learning', 'Other'] as const
export const stages = ['Planned', 'Practicing', 'Demonstrated'] as const
type Base = { id: string; date: string; note: string }
export type Entry = Base & {
  kind: 'entry'
  title: string
  category: (typeof categories)[number]
  source: string
  goalId: string
}
export type Goal = Base & { kind: 'goal'; title: string; feedback: string; stage: (typeof stages)[number] }
export type Assessment = Base & { kind: 'assessment'; title: string; start: string }
export type Log = Base & { kind: 'focus'; planned: number; actual: number; interruptions: number }
export type Impact = Entry | Goal | Assessment | Log
export type WriteImpact = (row: Impact, method: 'POST' | 'PUT' | 'DELETE', revision: number) => Promise<void>
export type Suggestion = Pick<Entry, 'title' | 'date' | 'category' | 'source'> & {
  detail: string
  href?: string
}
export const blank = (date: string) => ({ id: crypto.randomUUID(), date, note: '' })
export function newEntry(date: string, item?: Suggestion, goalId = ''): Entry {
  return {
    ...blank(item?.date ?? date),
    kind: 'entry',
    title: item?.title.slice(0, 240) ?? '',
    category: item?.category ?? 'Delivery',
    source: item?.source ?? '',
    goalId,
  }
}
export function suggestions(items: RecordItem[], index: EngineeringIndex, now: number, example: boolean) {
  const rows = reportable(items).filter((r) => r.status !== 'Canceled')
  const visible = new Set(rows.map((r) => r.id))
  const found = new Map<string, Suggestion>()
  function add(
    at: number | undefined,
    source: string,
    category: Entry['category'],
    title: string,
    detail: string,
    href?: string,
  ) {
    if (!at || at > now) return
    found.set(source, { source, category, title, date: dateKey(new Date(at)), detail, href })
  }
  for (const r of rows) {
    if (r.kind === 'issue' && r.status === 'Completed')
      add(r.completedAt, 'task:' + r.id, 'Delivery', r.title, 'Completed task', '#/tasks/' + r.id)
    if (r.kind === 'incident' && r.incident?.resolvedAt)
      add(
        r.incident.resolvedAt,
        'incident:' + r.id,
        'Incident',
        r.title,
        'Resolved incident · confirm your role',
        '#/incidents/' + r.id,
      )
  }
  for (const row of index.values()) {
    const { flow: p, activity: a } = row
    if (!a || !p) continue
    const key = row.key.toLowerCase()
    const url = example ? undefined : 'https://github.com/' + p.repo + '/pull/' + p.number
    if (a.mine && p.merged) {
      add(p.merged * 1000, 'merge:' + key, 'Delivery', p.title, 'Merged · ' + row.key, url)
      for (const r of row.deployments) {
        const d = r.deployment
        if (visible.has(r.id) && d?.environment === 'Production' && d.outcome === 'Deployed')
          add(d.at, 'release:' + r.id, 'Delivery', r.title, 'Deployed · ' + row.key, '#/deployments/' + r.id)
      }
    }
    if (!a.mine)
      for (const time of a.reviewed)
        add(time * 1000, 'review:' + key + ':' + time, 'Review', p.title, 'Reviewed · ' + row.key, url)
  }
  return [...found.values()].sort((a, b) => b.date.localeCompare(a.date))
}

export function draftAssessment(start: string, date: string, entries: Entry[], goals: Goal[]): Assessment {
  const selected = entries.filter((e) => e.date >= start && e.date <= date)
  const lines = selected.map((e) => {
    const goal = goals.find((g) => g.id === e.goalId)
    return (
      '- ' +
      e.title +
      ' (' +
      e.date +
      ' · ' +
      e.category +
      (goal ? ' · ' + goal.title : '') +
      ')' +
      (e.note ? '\n  ' + e.note : '')
    )
  })
  const next = goals
    .filter((g) => g.stage !== 'Demonstrated')
    .map((g) => '- ' + g.title + ' · ' + g.stage + ' · due ' + g.date)
  return {
    ...blank(date),
    kind: 'assessment',
    start,
    title: 'Self-assessment · ' + start + ' to ' + date,
    note: ['Impact', ...lines, '', 'What I learned', '', 'Next steps', ...next].join('\n'),
  }
}
