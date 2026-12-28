import { routeFor } from './navigation.ts'
import { assessment } from '../domains/delivery/domain.ts'
import { allocations, investmentReturn, objectiveProgress } from '../domains/strategy/domain.ts'
import { teamHealth, telemetry } from '../domains/insights/domain.ts'
import { insightView } from '../domains/insights/view.ts'
import { buildReport } from '../domains/insights/report.ts'
import { indicators, trend } from '../domains/insights/indicators.ts'
import { review } from '../domains/insights/review.ts'
import { reportable } from '../domains/insights/privacy.ts'
import { memberOverview } from '../domains/people/roster.ts'
import { isOneOnOne } from '../domains/people/domain.ts'
import { hasWorkflow } from '../collections/filters.ts'
import { identifier } from '../editor/identifier.ts'
import { names, type RecordItem } from '../workspace.ts'
import type { AgentSource } from './agentContext.ts'

export function pageFacts({ page, items, today }: AgentSource) {
  const view = insightView(page.key, page.insightQuery, today)
  const { days, template, indicator, from, to, custom } = view
  const period = { from, to, days }
  switch (page.key) {
    case 'insights': {
      const { projects, attention } = review(items, today, days, to)
      return {
        ...period,
        activity: telemetry(items, to, days),
        teamPulse: teamHealth(items, to, days),
        activeProjects: projects.length,
        needsAttention: attention.length,
      }
    }
    case 'metrics': {
      const { selected } = indicators(items, indicator)
      const current = selected && trend(selected, to, days, custom)
      return {
        ...period,
        activity: telemetry(items, to, days),
        indicator: selected && {
          title: selected.title.slice(0, 120),
          value: current.value,
          goal: selected.goal,
          unit: selected.unit?.slice(0, 50),
          data: current.data,
          distance: current.distance,
          change: current.change,
        },
      }
    }
    case 'health':
      return { ...period, teamPulse: teamHealth(items, to, days) }
    case 'reports': {
      const { body } = buildReport(items, today, template, view)
      return {
        ...period,
        template: template.title,
        report: body.slice(0, 2500),
        truncated: body.length > 2500,
      }
    }
    case 'strategy':
      return { totals: allocations(items).slice(0, 12) }
  }
}

function measures(row: RecordItem, { items, today, page, item }: AgentSource) {
  if (row.kind === 'person' && page.key === 'team' && !page.memberTab) {
    const { owned, work } = memberOverview(row, items)
    return { leads: owned.slice(0, 5).map((p) => p.title.slice(0, 120)), openAssignments: work.length }
  }
  if (row.kind === 'project') {
    const scoped = page.key === 'insights' && !item ? reportable(items) : items
    const { health, total, complete, signals } = assessment(row, scoped, today)
    return {
      health,
      tasks: total,
      completedTasks: complete,
      reasons: signals.slice(0, 4).map((s) => s.reason + ' · ' + s.subject.title.slice(0, 120)),
    }
  }
  if (row.kind === 'strategy')
    return {
      cost: row.baseline,
      benefit: row.value,
      currency: row.unit || 'USD',
      returnPercent: investmentReturn(row),
      effortDays: row.effortDays,
      actualCost: row.actualCost,
      actualBenefit: row.actualBenefit,
      realizedReturnPercent: investmentReturn({ baseline: row.actualCost, value: row.actualBenefit }),
    }
  if (row.kind === 'objective') return { progressPercent: objectiveProgress(row) }
  if (row.kind === 'budget')
    return { actual: row.value, approved: row.goal, remaining: allocations([row])[0]?.remaining }
  if (row.kind === 'metric') {
    const { custom, to, days } = insightView(page.key, page.insightQuery, today)
    const series = item ? undefined : trend(row, to, days, custom)
    const readings = series ? series.data : row.history?.slice(-6)
    const value = series ? series.value : row.value
    const gap = value != null && row.goal != null ? Number((value - row.goal).toPrecision(12)) : undefined
    const unit = row.unit === '%' ? 'percentage points' : (row.unit ?? 'units')
    if (gap == null) return { readings, value }
    const amount = (n?: number) => String(n) + (row.unit || '')
    const comparison =
      gap === 0
        ? 'at goal'
        : Math.abs(gap) + ' ' + unit + (gap < 0 ? ' below' : ' above') + ' the goal of ' + amount(row.goal)
    const measurement = row.title.slice(0, 120) + ' is ' + amount(value) + ', which is ' + comparison + '.'
    return { measurement, readings, value }
  }
}

export const currentBodyLimit = 2800

export function describe(source: AgentSource) {
  const titles = new Map(source.items.map((r) => [r.id, r.title.slice(0, 120)]))
  const title = (id?: string) => (id ? titles.get(id) : undefined)
  return (r: RecordItem, current = false) => {
    const memberTab = source.page.memberTab && source.page.memberTab !== 'overview'
    const personal = ['person', 'growth', 'delegation'].includes(r.kind) || isOneOnOne(r)
    const reportPreview = source.page.key === 'reports' && !source.item && r.kind === 'report'
    const showBody = current
      ? !memberTab
      : !reportPreview && (!personal || (memberTab && r.kind !== 'person'))
    const offset = current && r.kind === 'document' ? (source.readingOffset ?? 0) : 0
    const text =
      showBody && r.kind !== 'link'
        ? r.body.slice(offset, offset + (current ? currentBodyLimit : 360))
        : undefined
    const facts = {
      code: identifier(r),
      href: '#/' + routeFor(r, source.page),
      type: names[r.kind],
      title: r.title.slice(0, 240),
      description: text,
      descriptionTruncated: text && (offset > 0 || text.length < r.body.length) ? true : undefined,
      visibleExcerpt: text && current && source.readingOffset != null ? true : undefined,
      service: title(r.deployment?.serviceId ?? r.incident?.serviceId),
      team: r.service?.teamName?.slice(0, 120),
      tier: r.service?.tier,
      environment: r.deployment?.environment ?? r.incident?.environment,
      severity: r.incident?.severity,
      outcome: r.deployment?.outcome,
      eventTime: r.incident?.at ?? r.deployment?.at,
      resolvedAt: r.incident?.resolvedAt,
      recoveredAt: r.deployment?.recoveredAt,
      status: hasWorkflow(r.kind) ? r.status : undefined,
      priority: r.priority,
      execution: r.execution,
      autonomy: r.autonomy,
      nextStep: r.nextStep,
      role: r.role,
      project: title(r.projectId),
      objective: title(r.objectiveId),
      owner: title(r.owner),
      participants: r.people?.slice(0, 8).map(title).filter(Boolean),
      source: title(r.sourceId),
      start: r.start,
      due: r.target,
      time: r.time,
      duration: r.minutes != null ? r.minutes + ' minutes' : undefined,
      focusDate: r.focusDate,
      focusTime: r.focusTime,
      category: r.category,
      health: r.health,
      cadence: r.cadence,
      power: r.power,
      interest: r.interest,
      communication: r.communication?.slice(0, 240),
      rationale: r.rationale?.slice(0, 440),
      labels: r.labels?.slice(0, 8).map((l) => l.slice(0, 50)),
      value: r.value,
      baseline: r.baseline,
      goal: r.goal,
      unit: r.unit,
      comments: current && showBody ? r.comments?.slice(-4).map((c) => c.body.slice(0, 320)) : undefined,
      ...measures(r, source),
    }
    return Object.fromEntries(
      Object.entries(facts).filter(([, v]) => v != null && v !== '' && (!Array.isArray(v) || v.length)),
    )
  }
}
