import type { RecordItem } from '../../../workspace.ts'
import type { Move } from '../../insights/moveRules.ts'
import { homeMoves } from '../../insights/overviewData.ts'
import { deadlineEvidence } from '../../insights/predictability.ts'
import { insightView } from '../../insights/view.ts'

export type Advice = { source: Move; move: Move }

// Insights groups work across projects. Each Home draft should concern only its own record.
export function priorityAdvice(items: RecordItem[], today: string) {
  const byRecord = new Map<string, Advice>()
  for (const source of homeMoves(items, insightView('insights', '', today), today)) {
    const { id } = source
    if (id !== 'risks' && id !== 'deadlines' && id !== 'overdue') continue
    for (const row of source.rows) {
      const reason = id === 'risks' ? row.health + ' priority risk' : deadlineEvidence(row, today)
      const action =
        id === 'risks'
          ? row.owner
            ? 'Confirm the mitigation plan and next review date with the owner.'
            : 'Assign an owner and agree on a mitigation plan and review date.'
          : id === 'overdue'
            ? 'Clear any blockers or agree on a new due date. Check progress tomorrow.'
            : source.action
      const title = (id === 'risks' ? 'Review mitigation for ' : 'Follow up on ') + row.title
      byRecord.set(row.id, { source, move: { id, title, reason, action, rows: [row] } })
    }
  }
  return byRecord
}
