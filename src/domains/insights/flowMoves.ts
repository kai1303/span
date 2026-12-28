import type { Move } from './moveRules.ts'
import { middle, type FlowData } from './flowData.ts'
import { hour, elapsed } from './flowTypes.ts'

export function flowMoves(f: FlowData, fresh: boolean) {
  const moves: Move[] = []
  const waiting = f.waiting.filter((j) => j.pending != null && j.pending >= 24 * hour)
  if (fresh && waiting.length)
    moves.push({
      id: 'pickup',
      title: 'Clear the review queue',
      reason:
        waiting.length +
        (waiting.length === 1 ? ' open review request has waited' : ' open review requests have waited') +
        ' at least 24 hours. Oldest · ' +
        elapsed(waiting[0].pending) +
        '.',
      action:
        'Confirm the oldest requests still need review. Assign a backup reviewer and check the queue tomorrow.',
      rows: [],
      journeys: waiting,
    })
  if (f.blocked.length)
    moves.push({
      id: 'blocked',
      title: 'Unblock marked tasks',
      reason:
        f.blocked.length +
        ' open ' +
        (f.blocked.length === 1 ? 'task carries' : 'tasks carry') +
        ' the Blocked label.',
      action:
        'Confirm the dependency, agree on an owner and review date, and remove the label once work can proceed.',
      rows: f.blocked.map((t) => t.row),
    })
  if (f.aged.length)
    moves.push({
      id: 'aging',
      title: 'Check aging work',
      reason:
        f.aged.length +
        (f.aged.length === 1 ? ' task has been' : ' tasks have been') +
        ' in progress for at least seven days.',
      action:
        'Ask which dependency is blocking each task. Agree on the next verifiable step before starting more work.',
      rows: f.aged.map((t) => t.row),
    })
  const current = f.merged.filter((j) => j.pickup != null),
    prior = f.prior.filter((j) => j.pickup != null)
  const a = middle(current, 'pickup'),
    b = middle(prior, 'pickup')
  if (current.length >= 3 && prior.length >= 3 && a != null && b != null && a >= b * 1.25 && a - b >= hour)
    moves.push({
      id: 'slowReview',
      title: 'Investigate slower review pickup',
      summary: elapsed(b) + ' → ' + elapsed(a),
      reason:
        'Median pickup rose from ' +
        elapsed(b) +
        ' (' +
        prior.length +
        ' PRs) to ' +
        elapsed(a) +
        ' (' +
        current.length +
        ' PRs).',
      action:
        'Check the request-day heatmap. Try rotating review duty for one week and compare median pickup.',
      rows: [],
      journeys: [...current, ...prior],
    })
  if (f.reviewed.length >= 5 && f.rework.length / f.reviewed.length >= 0.4)
    moves.push({
      id: 'rework',
      title: 'Inspect requested changes',
      summary: f.rework.length + ' / ' + f.reviewed.length + ' PRs',
      reason: f.rework.length + ' of ' + f.reviewed.length + ' reviewed PRs received change requests.',
      action:
        'Check for repeated feedback. Try a pre-review checklist and track the change-request rate next period.',
      rows: [],
      journeys: f.rework,
    })
  const delayed = f.merged.filter((j) => j.deploy != null && j.deploy >= 24 * hour)
  if (delayed.length >= 2)
    moves.push({
      id: 'release',
      title: 'Inspect deployment delays',
      reason: delayed.length + ' linked releases took at least 24 hours after merge.',
      action:
        'Check release windows and deployment gates. Compare merge-to-production time after the next release.',
      rows: [],
      journeys: delayed,
    })
  return moves
}
