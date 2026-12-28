import type { RecordItem } from '../../workspace.ts'
import type { Signal } from './home/briefingSignals.ts'
import { recommend, deliveryDate, eligibleOwner, type Plan } from './recommendations.ts'
import { visibleKnowledge } from './knowledgeMap.ts'
import { active } from '../delivery/domain.ts'

export type Recovery = { parentId: string; label: string; plan: Plan }

// Every choice is rebuilt from the visible path at approval. No commands come from a quote.
export function recoveryOptions(signal: Signal, items: RecordItem[], today: string) {
  const impact = signal.impact
  if (signal.recovery) return []
  const base = recommend(signal, today, items)
  const options: (Signal & { recovery: Recovery })[] = []
  const added = new Set<string>()
  function add(row: RecordItem, label: string, plan: Plan) {
    const id = JSON.stringify(['recovery', plan.kind, row.id])
    if (added.has(id)) return
    added.add(id)
    options.push({
      ...signal,
      id,
      category: row.kind === 'commitment' ? 'Commitment' : 'Risk',
      title: row.title,
      records: [row],
      detail: plan.steps,
      day: row.target || undefined,
      recovery: { parentId: signal.id, label: label + ' · ' + row.title, plan },
    })
  }
  const primary = signal.records[0]
  function addReview() {
    if (
      base.kind === 'date' &&
      primary &&
      primary === base.row &&
      (primary.kind === 'risk' || primary.kind === 'commitment')
    ) {
      add(primary, 'Review before changing dates', {
        kind: 'calendar',
        source: primary,
        day: today,
        title: ('Schedule review · ' + primary.title).slice(0, 500),
        steps:
          'Reserve 15 minutes to review the schedule for ' + primary.title + ' and keep the current date.',
      })
    }
  }
  if (!impact) {
    addReview()
    return options
  }
  const rows = new Map(visibleKnowledge(items).map((r) => [r.id, r]))
  const canAssign = items.some(eligibleOwner)
  const targets = [
    ...(primary ? [primary.id] : []),
    ...impact.roots.map((r) => r.id),
    ...impact.affected.map((r) => r.id),
  ]
  for (const id of new Set(targets)) {
    const row = rows.get(id)
    if (!row || !active(row)) continue
    if (
      row.kind === 'commitment' &&
      row.target &&
      !impact.cycle &&
      !impact.limited &&
      (row.id === primary?.id || impact.affected.some((p) => p.id === row.id))
    ) {
      const path = impact.affected.find((p) => p.id === id)
      const date = deliveryDate(signal, row, rows, today)
      if (date && (path || signal.category === 'Risk')) {
        add(row, 'Reschedule delivery', date)
      } else if (path) {
        add(row, 'Review delivery', {
          kind: 'calendar',
          source: row,
          day: today,
          deadline: row.target,
          title: ('Recovery check · ' + row.title).slice(0, 500),
          steps:
            'Reserve 15 minutes before ' +
            row.target +
            ' to confirm whether ' +
            row.title +
            ' can still ship despite ' +
            signal.title +
            '.',
        })
      }
    }
    if (
      !row.owner &&
      canAssign &&
      ['incident', 'project', 'service', 'risk', 'commitment'].includes(row.kind)
    )
      add(row, 'Assign owner', {
        kind: 'assign',
        row,
        steps:
          'Choose an owner for ' + row.title + ' to coordinate recovery. The underlying risk stays open.',
      })
    if (
      row.id !== primary?.id &&
      row.kind === 'risk' &&
      row.target !== today &&
      (!row.target || row.target < today) &&
      (!row.start || row.start <= today)
    ) {
      add(row, 'Review risk today', {
        kind: 'date',
        row,
        target: today,
        steps: 'Set a mitigation review for ' + row.title + ' today to unblock ' + signal.title + '.',
      })
    }
  }
  addReview()
  return options
}
