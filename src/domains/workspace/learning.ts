import type { ActionReceipt, RecordItem } from '../../workspace.ts'
import type { Checks, Outcome } from './actionOutcomes.ts'
import type { Signal } from './home/briefingSignals.ts'
import { recommend, followupKey, type Plan, type Observation } from './recommendations.ts'
import { recoveryOptions } from './recovery.ts'

const names = {
  date: 'Change date',
  assign: 'Assign owner',
  calendar: 'Reserve time',
  register: 'Register risk',
  retire: 'Cancel decision',
  dismiss: 'Dismiss claim',
  compare: 'Compare entries',
} satisfies Record<Plan['kind'], string>
export function planLabel(kind: string | null) {
  return kind && Object.hasOwn(names, kind) ? names[kind as Plan['kind']] : 'Recommendation'
}
function kindOf(a: ActionReceipt): Plan['kind'] | undefined {
  switch (a.field) {
    case 'rejected':
      return a.after && Object.hasOwn(names, a.after) ? (a.after as Plan['kind']) : undefined
    case 'created':
      return a.after === 'meeting' ? 'calendar' : 'register'
    case 'owner':
      return 'assign'
    case 'status':
      return 'retire'
    case 'target':
      return 'date'
    case 'claim':
      return 'dismiss'
    case 'comparison':
      return 'compare'
  }
}
type Votes = {
  category: string
  kind: Plan['kind']
  approved: number
  rejected: number
  resolved: number
  followup: number
}
export type Preferences = {
  followups: Set<string>
  stats: Map<string, Votes>
  rejected: Set<string>
  decisions: Map<string, boolean>
}

// Rebuild on each refresh. One vote per finding and action, regardless of poll count.
// Reopened findings lose their previous success and undo removes its vote.
export function learnPreferences(actions: Outcome[], checks?: Checks): Preferences {
  const stats = new Map<string, Votes>(),
    rejected = new Set<string>(),
    decisions = new Map<string, boolean>()
  const followups = new Set<string>()
  const sorted = [...actions].sort((a, b) => b.receipt.at - a.receipt.at || b.receipt.id - a.receipt.id)
  for (const { receipt: a, state, row } of sorted) {
    const kind = kindOf(a)
    if (!kind || a.undone || state === 'Undone' || state === 'Superseded') continue
    if (!row && !['rejected', 'comparison', 'claim'].includes(a.field)) continue
    const key = a.key + '/' + kind
    if (decisions.has(key)) continue
    const declined = a.field === 'rejected'
    decisions.set(key, declined)
    const match = checks?.matches.get(a.key)
    const identity = checks?.rejectionKeys?.get(key) ?? (match && followupKey(match))
    if (state === 'Follow up' && identity) followups.add(identity)
    if (declined && identity) rejected.add(identity + '/' + kind)
    if (decisions.size > 120) continue
    const category = a.key.split('/')[0]
    const group = category + '/' + kind
    const v = stats.get(group) ?? { category, kind, approved: 0, rejected: 0, resolved: 0, followup: 0 }
    if (declined) v.rejected++
    else {
      v.approved++
      if (state === 'Resolved') v.resolved++
      if (state === 'Follow up') v.followup++
    }
    stats.set(group, v)
  }
  return { stats, rejected, decisions, followups }
}

function score(v?: Votes) {
  if (!v || v.approved + v.rejected < 3) return 0
  return (v.approved - v.rejected + 2 * (v.resolved - v.followup)) / (4 + v.approved + v.rejected)
}

// An explanation refers only to the current finding and policy-approved plan.
export function actionRationale(finding: Observation, plan: Plan) {
  switch (plan.kind) {
    case 'date':
      if (plan.row.kind === 'risk')
        return plan.row.target
          ? 'The risk is still open. Moving its review keeps mitigation on the schedule.'
          : 'This open risk has no review date.'
      return plan.prerequisite
        ? 'A prerequisite is due on ' +
            plan.prerequisite +
            ', after the current commitment. The proposed date allows time for handoff.'
        : 'The commitment is overdue. A new date gives the owner a target to confirm.'
    case 'assign':
      return 'The record has no owner. Assigning one makes responsibility explicit.'
    case 'register':
      return 'A source reports a dependency. Registering the risk gives it a review date.'
    case 'compare':
      return 'Similar names can refer to different entities. Compare their identifiers and connections before merging.'
    case 'retire':
      return 'Two saved decisions conflict. Retiring the superseded one preserves its rationale.'
    case 'dismiss':
      return 'check' in finding && finding.check === 'Age'
        ? 'Older evidence may still be valid. Verify it before removing the link.'
        : 'Conflicting evidence needs review before any claim is dismissed.'
    case 'calendar':
      if ('category' in finding && finding.forecast && !finding.recovery) {
        const f = finding.forecast
        return f.kind === 'stall'
          ? 'Work has stalled. A review can identify blockers before estimating another finish date.'
          : 'At the measured pace, the project may have ' +
              f.scopeGap +
              ' open ' +
              (f.scopeGap === 1 ? 'task' : 'tasks') +
              ' at the deadline. A review can resolve scope or capacity questions.'
      }
      if (('category' in finding ? finding.category : finding.check) === 'Ownership')
        return 'A handoff review lets the team confirm responsibility before changing an owner.'
      if ('category' in finding && finding.category === 'Commitment')
        return 'A check-in helps confirm delivery before anyone moves the commitment.'
      return 'A review lets you check the risk with the people involved while keeping the deadline unchanged.'
  }
}

export function rankingEvidence(candidate: { rejected: boolean; stats?: Votes }) {
  if (candidate.rejected) return 'Rejected for this finding'
  const v = candidate.stats
  if (!v) return 'No similar decisions yet'
  const n = v.approved + v.rejected
  if (n < 3) return n + ' of 3 decisions needed to influence ranking'
  return (
    v.approved +
    ' approved · ' +
    v.rejected +
    ' rejected · ' +
    v.resolved +
    ' resolved · ' +
    v.followup +
    ' need follow-up'
  )
}

// Rank only plans the normal policy already permits. No inferred dates, owners or operations.
export function rankedActions(
  finding: Signal,
  items: RecordItem[],
  today: string,
  preferences?: Preferences,
) {
  const alternatives = recoveryOptions(finding, items, today)
  const plans = [finding, ...alternatives].map((option) => {
    const plan = recommend(option, today, items)
    const stats = preferences?.stats.get(option.category + '/' + plan.kind)
    const rejected = preferences?.rejected.has(followupKey(option) + '/' + plan.kind) ?? false
    return { option, plan, stats, rejected, score: rejected ? -10 : score(stats) }
  })
  const original = plans[0]
  const ranked = plans.slice().sort((a, b) => b.score - a.score)
  const best = ranked[0]
  const changed = best !== original
  const basis = best.score > 0 ? best : original
  const explanation = !changed
    ? undefined
    : original.rejected
      ? 'You rejected the previous suggestion.'
      : planLabel(basis.plan.kind) + ' · ' + rankingEvidence(basis)
  function explainOrder() {
    if (best.rejected)
      return 'Every available action was rejected. Review again only if circumstances have changed.'
    if (ranked.length === 1) return 'This is the only action supported by the current evidence.'
    if (original.rejected) return 'Your rejection moved the previous suggestion below the remaining choices.'
    if (ranked[1].rejected) return 'You rejected the other available choices.'
    if (ranked.every((p) => !p.stats && !p.rejected))
      return 'Span uses the default order until it has feedback on similar actions.'
    if (best.score === ranked[1].score) return 'The top choices are tied. The default order breaks the tie.'
    const checked = [best, ranked[1]].some(
      ({ stats }) => stats && (stats.resolved || stats.followup) && stats.approved + stats.rejected >= 3,
    )
    return checked
      ? 'Past decisions and checked outcomes put this action first.'
      : 'Past approvals and rejections put this action first.'
  }
  return { ranked, best, explanation, reason: explainOrder() }
}
