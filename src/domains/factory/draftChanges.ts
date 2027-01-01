import { diffLines } from 'diff'
import type { SpecKit } from './model.ts'

// These are the inputs staged in the disposable Spec Kit checkout, not a Git patch.
const documents = ['research', 'spec', 'plan', 'tasks', 'analysis'] as const
export type DraftFile = (typeof documents)[number]

export function draftChanges(kit: SpecKit, revision = kit.revisions.length) {
  const current = kit.revisions[revision - 1]?.documents
  const previous = kit.revisions[revision - 2]?.documents
  if (!current) return []
  return documents.flatMap((id) => {
    const before = previous?.[id] ?? ''
    const after = current[id] ?? ''
    if (before === after) return []
    const chunks = diffLines(before, after)
    let added = 0
    let removed = 0
    for (const chunk of chunks) {
      if (chunk.added) added += chunk.count
      if (chunk.removed) removed += chunk.count
    }
    return [{ id, path: 'specs/001-span/' + id + '.md', added, removed, chunks }]
  })
}
