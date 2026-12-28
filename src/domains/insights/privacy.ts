import type { RecordItem } from '../../workspace.ts'
import { isOneOnOne } from '../people/domain.ts'

// Exclude descendants too. An orphaned source cannot be verified as safe.
export function reportable(items: RecordItem[]) {
  const byId = new Map(items.map((r) => [r.id, r]))
  return items.filter((row) => {
    let current: RecordItem | undefined = row
    const seen = new Set<string>()
    while (current) {
      if (
        isOneOnOne(current) ||
        ['growth', 'pulse', 'person', 'report', 'delegation', 'candidate', 'position'].includes(current.kind)
      )
        return false
      if (!current.sourceId) return true
      if (seen.has(current.sourceId)) return false
      seen.add(current.sourceId)
      current = byId.get(current.sourceId)
    }
    return false
  })
}
