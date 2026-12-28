import { withSavedRecord, type RecordItem } from '../../workspace.ts'
import type { Snapshot } from './repository'

// Only a single-record response based on this snapshot can replace a full workspace read.
export function confirmedSnapshot(
  saved: Snapshot,
  sent: RecordItem,
  received: RecordItem | undefined,
  tag: string | null,
): Snapshot | undefined {
  // Accepting an offer creates the Team record in the same revision.
  if (received?.candidate?.memberId) return
  if (!received || received.id !== sent.id || received.kind !== sent.kind || !received.updated) return
  const revision = saved.revision + 1
  if (tag !== '"' + revision + '"') return
  return { revision, data: withSavedRecord(saved.data, received) }
}
