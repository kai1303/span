import type { outlook } from './predictability.ts'
import type { Journey } from './flowTypes.ts'
import type { RecordItem } from '../../workspace.ts'
import type { RoadmapAlignment } from './alignment.ts'
import type { Investment } from './investment.ts'
import type { deliveryStats } from './performance.ts'
import { dateKey } from '../../design-system/dates.ts'

export type Move = {
  id:
    | 'risks'
    | 'overdue'
    | 'deadlines'
    | 'timing'
    | 'fixes'
    | 'labels'
    | 'alignment'
    | 'pickup'
    | 'aging'
    | 'rework'
    | 'release'
    | 'slowReview'
    | 'blocked'
  title: string
  summary?: string
  reason: string
  action: string
  rows: RecordItem[]
  journeys?: Journey[]
}

export function nextMoves(
  stats: ReturnType<typeof deliveryStats>,
  risks: RecordItem[],
  allocation: Investment,
  alignment?: RoadmapAlignment,
  upcoming?: ReturnType<typeof outlook>,
) {
  const moves: Move[] = []
  const { overdue, deadlines, previous, historical } = stats
  const severe = risks
    .filter((r) => r.health === 'Critical' || r.health === 'High')
    .sort(
      (a, b) =>
        Number(b.health === 'Critical') - Number(a.health === 'Critical') ||
        (a.target || '9999').localeCompare(b.target || '9999'),
    )
  if (!historical && severe.length)
    moves.push({
      id: 'risks',
      title: 'Resolve high-priority risks',
      reason:
        severe.length +
        ' open ' +
        (severe.length === 1 ? 'risk is' : 'risks are') +
        ' rated High or Critical.',
      action:
        'Confirm a mitigation and a review date with each owner. Check that no high-priority risk is left without a plan.',
      rows: severe,
    })
  if (!historical && upcoming?.flagged.length) {
    const { flagged, rows } = upcoming
    moves.push({
      id: 'deadlines',
      title: 'Check upcoming deadlines',
      summary: flagged.length + ' at risk',
      reason:
        rows.length +
        (rows.length === 1 ? ' item due' : ' items due') +
        ' in the next 7 days. First deadline at risk on ' +
        flagged[0].target +
        '.',
      action: 'Clear blockers or confirm a start with the owner before the deadline.',
      rows: flagged,
    })
  }
  if (!historical && overdue.length)
    moves.push({
      id: 'overdue',
      title: 'Review overdue work',
      reason:
        overdue.length +
        ' overdue ' +
        (overdue.length === 1 ? 'item' : 'items') +
        ' · oldest due ' +
        overdue[0].target,
      action:
        'Start with the oldest item. Clear its blocker or agree on a new date, then check the overdue count tomorrow.',
      rows: overdue,
    })
  if (deadlines.rate != null && previous.rate != null && deadlines.rate < previous.rate)
    moves.push({
      id: 'timing',
      title: 'Review missed deadlines',
      summary: previous.rate + '% → ' + deadlines.rate + '%',
      reason:
        'On-time delivery fell from ' +
        previous.rate +
        '% to ' +
        deadlines.rate +
        '% (' +
        deadlines.onTime.length +
        ' of ' +
        deadlines.dated.length +
        ' dated completions).',
      action:
        'Compare late items with the previous period. Identify a shared delay and check the on-time rate next period.',
      rows: [...deadlines.dated, ...previous.dated],
    })
  const fixes = allocation.groups.find((g) => g.label === 'Bug fixes')!
  if (
    fixes.share != null &&
    fixes.priorShare != null &&
    fixes.current.length >= 2 &&
    fixes.share - fixes.priorShare >= 10
  )
    moves.push({
      id: 'fixes',
      title: 'Check for recurring bugs',
      summary: Math.round(fixes.priorShare) + '% → ' + Math.round(fixes.share) + '%',
      reason:
        'Bug fixes rose from ' +
        Math.round(fixes.priorShare) +
        '% to ' +
        Math.round(fixes.share) +
        '% of completed tasks (' +
        fixes.current.length +
        ' of ' +
        allocation.current.length +
        ', previously ' +
        fixes.previous.length +
        ' of ' +
        allocation.previous.length +
        ').',
      action:
        'Check the fixes for a common cause. Add a regression test where bugs recur and compare the share next period.',
      rows: [...fixes.current, ...fixes.previous],
    })
  const off = alignment?.groups.find((g) => g.key === 'off')
  if (
    off &&
    off.share != null &&
    off.priorShare != null &&
    off.current.length >= 2 &&
    off.share - off.priorShare >= 10
  )
    moves.push({
      id: 'alignment',
      title: 'Review off-roadmap work',
      summary: Math.round(off.priorShare) + '% → ' + Math.round(off.share) + '%',
      reason:
        'Tasks marked off roadmap rose from ' +
        Math.round(off.priorShare) +
        '% to ' +
        Math.round(off.share) +
        '% of completed tasks (' +
        off.current.length +
        ' of ' +
        allocation.current.length +
        ', previously ' +
        off.previous.length +
        ' of ' +
        allocation.previous.length +
        ').',
      action:
        'Check what prompted the extra work and decide which commitments to adjust. Review unmapped tasks before changing the plan.',
      rows: [...off.current, ...off.previous],
    })
  const unknown = allocation.groups.find((g) => g.label === 'Unclassified')!.current
  if (unknown.length)
    moves.push({
      id: 'labels',
      title: 'Classify completed tasks',
      reason:
        unknown.length +
        ' of ' +
        allocation.current.length +
        (allocation.current.length === 1 ? ' completed task' : ' completed tasks') +
        (unknown.length === 1 ? ' needs' : ' need') +
        ' a clear work category.',
      action:
        'Add one work category to each task. Choose Feature, Bug, Technical debt, Maintenance or Incident. Keep any unrelated labels.',
      rows: unknown,
    })
  return moves
}

export function followUp(move: Move): Partial<RecordItem> {
  const projectId = move.rows[0]?.projectId ?? ''
  const lines = move.rows.slice(0, 10).map((r) => {
    const date = r.completedAt
      ? 'completed ' + dateKey(new Date(r.completedAt))
      : r.target
        ? 'due ' + r.target
        : r.status
    return '- ' + r.title.replace(/\s+/g, ' ').slice(0, 120) + ' (' + date + ')'
  })
  for (const j of move.journeys?.slice(0, 10) ?? [])
    lines.push('- ' + j.id + ' · ' + j.pr.title.replace(/\s+/g, ' ').slice(0, 120))
  if (move.rows.length > 10) lines.push('… and ' + (move.rows.length - 10) + ' more in Insights')
  return {
    title: move.title,
    body: [move.reason, move.action, lines.join('\n')].join('\n\n'),
    projectId: move.rows.every((r) => r.projectId === projectId) ? projectId : '',
  }
}
