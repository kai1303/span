import type { RecordItem } from '../../workspace.ts'
import { objectiveProgress } from '../strategy/domain.ts'
import { review, ownerNames } from './review.ts'
import { trend } from './indicators.ts'
import { duration, templates, type InsightRange } from './view.ts'

type Template = (typeof templates)[number]
type Details = { health?: string; due?: string; owner?: string; measure?: string }
export type ReportLine = Details & { item?: RecordItem; text: string; project?: string }
type Section = { title: string; lines: ReportLine[] }
export function buildReport(items: RecordItem[], today: string, template: Template, range?: InsightRange) {
  const { days = template.days, to = today, custom = false } = range ?? {}
  const facts = review(items, today, days, to)
  const { from, until, done, risks, decisions, due, projects, metrics, objectives } = facts
  const names = ownerNames(items)
  const projectName = new Map(items.filter((i) => i.kind === 'project').map((i) => [i.id, i.title]))
  const line = (item: RecordItem, details: Details = {}) => {
    const { health, due, owner, measure } = details
    const project = projectName.get(item.projectId)
    const date = due && (due < today ? 'overdue since ' : 'due ') + due
    const text = [item.title, project, health, date, owner, measure].filter(Boolean).join(' · ')
    return { item, project, ...details, text }
  }
  const dueLine = (r: RecordItem) =>
    line(r, {
      due: r.target,
      owner: names.get(r.owner ?? '') ?? (['decision', 'risk'].includes(r.kind) ? 'Unassigned' : undefined),
    })
  const delivered = {
    title: custom
      ? 'Delivered in this period'
      : days === 7
        ? 'Delivered this week'
        : 'Delivered in ' + duration(days),
    lines: done.map((i) => line(i)),
  }
  const health = {
    title: 'Project health',
    lines: projects.map(({ row, health }) => line(row, { health, owner: names.get(row.owner ?? '') })),
  }
  const blockers = { title: 'Risks and dependencies', lines: risks.map(dueLine) }
  const asks = { title: 'Decisions needed', lines: decisions.map(dueLine) }
  const deadlines = { title: 'Overdue or due through ' + until, lines: due.map(dueLine) }
  const goals = {
    title: 'Objective progress',
    lines: objectives.map((i) => {
      const score = objectiveProgress(i)
      return line(i, { measure: score == null ? undefined : score + '% of target change' })
    }),
  }
  const indicators = {
    title: 'Engineering indicators',
    lines: metrics.map((i) => {
      const value = trend(i, to, days, custom).value
      const measure =
        value == null
          ? 'No readings'
          : String(value) + (i.unit || '') + (i.goal == null ? '' : ' / goal ' + i.goal + (i.unit || ''))
      return line(i, { measure })
    }),
  }
  const prompts = {
    title: 'Reflection',
    lines: [
      'What changed because of my work?',
      'What should I delegate or stop?',
      'What needs my attention next week?',
    ].map((text) => ({ text })),
  }
  const sections: Section[] = {
    weekly: [delivered, health, blockers, asks, deadlines, goals, indicators],
    delivery: [health, blockers, asks, deadlines, delivered],
    monthly: [goals, indicators, health, delivered, blockers, asks, deadlines],
    reflection: [prompts, delivered, asks, deadlines],
  }[template.key]
  const summary = [
    done.length + ' completed',
    risks.length + (risks.length === 1 ? ' open risk or dependency' : ' open risks or dependencies'),
    decisions.length + ' pending decision' + (decisions.length === 1 ? '' : 's'),
  ].join(' · ')
  const title = template.title + ' · ' + (from === to ? to : from + ' – ' + to)
  const body = [
    title,
    summary,
    ...(custom
      ? [
          'Delivery and readings cover the selected dates. Open work, project health and objectives are current as of ' +
            today +
            '.',
        ]
      : []),
    ...sections.map(({ title, lines }) =>
      [title, ...(lines.length ? lines.map((r) => '• ' + r.text) : ['None recorded'])].join('\n'),
    ),
  ].join('\n\n')
  return { summary, body, sections, facts, title }
}
export function weeklyReview(items: RecordItem[], today: string) {
  return buildReport(items, today, templates[0])
}
export function weeklyReport(items: RecordItem[], today: string) {
  return weeklyReview(items, today).body
}
