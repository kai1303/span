import type { RecordItem } from '../../workspace.ts'

export type HiringReference = {
  id: string
  kind: 'position' | 'candidate'
  positionId?: string
  memberId?: string
}

// The graph may link to Hiring. Applicant details and position text stay here.
export function hiringReferences(items: RecordItem[]) {
  const refs: HiringReference[] = []
  for (const { kind, id, candidate } of items) {
    if (kind === 'position') refs.push({ kind, id })
    if (kind === 'candidate')
      refs.push({ kind, id, positionId: candidate?.positionId, memberId: candidate?.memberId })
  }
  return refs
}
