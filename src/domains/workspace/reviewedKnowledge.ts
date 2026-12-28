import type { RecordItem } from '../../workspace.ts'
import { currentClaim, type Claim } from './knowledge.ts'

// Quality can show a conflicting statement for review, but it must follow
// the same record and source visibility checks as an approved link.
export function claimVisible(records: Map<string, RecordItem>, claim: Claim) {
  const { subjectId, objectId, relation } = claim
  if (subjectId && !records.has(subjectId)) return false
  if (objectId && !records.has(objectId)) return false
  if (relation === 'custom') {
    if (!claim.pattern || claim.definition?.status !== 'certified') return false
    if (subjectId && records.get(subjectId)?.kind !== claim.pattern.from) return false
    if (objectId && records.get(objectId)?.kind !== claim.pattern.to) return false
  }
  return (
    claim.app !== 'documents' ||
    (claim.url.startsWith('#/documents/') &&
      records.get(claim.url.slice('#/documents/'.length))?.kind === 'document')
  )
}

export function savedConflict(records: Map<string, RecordItem>, claim: Claim) {
  if (!claim.subjectId || !currentClaim(claim)) return false
  const subject = records.get(claim.subjectId)
  const existing =
    claim.relation === 'ownedBy'
      ? subject?.owner
      : claim.relation === 'supports'
        ? subject?.objectiveId
        : undefined
  return !!existing && existing !== claim.objectId
}

// Never rebind a missing record by title, or let a reviewed statement override a saved field.
export function usableClaims(items: RecordItem[], claims: Claim[], timeline = false) {
  const records = new Map(items.map((row) => [row.id, row]))
  return claims.filter(
    (claim) =>
      claim.approved &&
      !claim.conflict &&
      (timeline || currentClaim(claim)) &&
      claimVisible(records, claim) &&
      !savedConflict(records, claim),
  )
}

export function claimEvidence(
  claims: Claim[],
  anchors: Set<string>,
  question: string,
  selection?: string | Set<string>,
  steps?: Map<string, number[]>,
) {
  const text = question.toLowerCase()
  const relevant = claims.filter((claim) => {
    if (selection) return typeof selection === 'string' ? claim.id === selection : selection.has(claim.id)
    if (claim.subjectId && anchors.has(claim.subjectId)) return true
    if (claim.objectId && anchors.has(claim.objectId)) return true
    if (claim.app === 'documents' && anchors.has(claim.url.slice('#/documents/'.length))) return true
    return [claim.subject, claim.object, claim.canonicalSubject, claim.canonicalObject].some(
      (s) => s && s.length >= 4 && text.includes(s.toLowerCase()),
    )
  })
  const order = selection instanceof Set ? new Map([...selection].map((id, i) => [id, i])) : undefined
  function priority(c: Claim) {
    if (order) return -(order.get(c.id) ?? order.size)
    return Number(
      (c.pattern && [c.pattern.verb, ...(c.definition?.aliases ?? [])].some((word) => text.includes(word))) ||
        false,
    )
  }
  return relevant
    .sort((a, b) => priority(b) - priority(a))
    .map(
      ({
        id,
        subject,
        relation,
        object,
        app,
        title,
        url,
        quote,
        observedAt,
        canonicalSubject,
        canonicalObject,
        validFrom,
        validUntil,
        temporalStatus,
        superseded,
        automatic,
        confidence,
        pattern,
        definition,
      }) => ({
        ...(pattern ? { pattern, definition } : {}),
        ...(steps?.has(id) ? { steps: steps.get(id) } : {}),
        subject,
        relation,
        object,
        app,
        title,
        url,
        quote,
        observedAt,
        canonicalSubject,
        canonicalObject,
        validFrom,
        validUntil,
        temporalStatus,
        superseded,
        automatic: automatic === true,
        ...(confidence ? { confidence: { score: confidence.score, providers: confidence.providers } } : {}),
      }),
    )
}
