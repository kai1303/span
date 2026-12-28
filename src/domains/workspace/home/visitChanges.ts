import type { RecordItem } from '../../../workspace.ts'
import { currentClaim, claimRelation, type Claim } from '../knowledge.ts'
import { visibleKnowledge } from '../knowledgeMap.ts'
import { usableClaims } from '../reviewedKnowledge.ts'

export type Visit = { at: number; rows: Record<string, string[]>; limited: boolean }
export type Update = { title: string; detail: string; row?: RecordItem; claim?: Claim }
const relevant = new Set([
  'project',
  'risk',
  'decision',
  'commitment',
  'service',
  'incident',
  'deployment',
  'objective',
  'issue',
])
async function digest(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(bytes, 0, 12), (b) => b.toString(16).padStart(2, '0')).join('')
}

// The browser remembers opaque comparison keys only. Display names, links and
// explanations always come from this visit's visible records and accepted facts.
export async function compareHome(
  items: RecordItem[],
  raw: Claim[],
  today: string,
  at: number,
  previous?: Visit,
) {
  const visible = visibleKnowledge(items)
  const index = new Map(visible.map((r) => [r.id, r]))
  const updates: Update[] = []
  const rows: Visit['rows'] = {}
  const work = visible
    .filter((r) => relevant.has(r.kind))
    .sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id))
  const claims = usableClaims(visible, raw).filter(
    (c) =>
      currentClaim(c) &&
      !c.superseded &&
      (!c.validFrom || c.validFrom <= today) &&
      (!c.validUntil || c.validUntil > today) &&
      ['ownedBy', 'dependsOn', 'blockedBy', 'decided', 'committedTo', 'supports'].includes(c.relation),
  )
  const limited = work.length > 1000 || claims.length > 1000
  const records = await Promise.all(
    work.slice(0, 1000).map(async (row) => {
      const id = await digest(['row', row.id])
      const properties = [
        row.owner,
        row.target,
        [row.status, row.health, row.incident?.resolvedAt, row.deployment?.outcome, row.value],
        [
          row.projectId,
          row.objectiveId,
          row.sourceId,
          row.service?.dependencies?.slice().sort(),
          row.incident?.causedBy,
          row.incident?.serviceId,
        ],
        row.kind === 'decision' ? [row.title, row.rationale] : undefined,
      ]
      const signatures = await Promise.all(properties.map((v, i) => digest([id, i, v])))
      rows[id] = signatures
      if (!previous) return
      const old = previous.rows[id]
      if (!old)
        return previous.limited
          ? undefined
          : { row, title: row.title, detail: 'New ' + (row.kind === 'issue' ? 'task' : row.kind) }
      const labels = [
        row.owner ? 'Owner · ' + (index.get(row.owner)?.title ?? 'Updated') : 'Owner removed',
        row.target ? 'Due ' + row.target : 'Deadline removed',
        'Status or progress · ' + row.status,
        'Dependencies or links changed',
        'Decision revised',
      ]
      const detail = labels.filter((_, i) => old[i] !== signatures[i]).join(' · ')
      if (detail) return { row, title: row.title, detail }
    }),
  )
  for (const record of records) if (record) updates.push(record)
  const facts = await Promise.all(
    claims.slice(0, 1000).map(async (c) => {
      const id = await digest([
        'claim',
        c.id,
        c.subjectId ?? c.subject,
        c.relation,
        c.objectId ?? c.object,
        c.validFrom,
        c.validUntil,
      ])
      rows[id] = []
      if (previous && !previous.limited && !previous.rows[id])
        return {
          title: c.subject + ' ' + claimRelation(c) + ' ' + c.object,
          detail:
            'New evidence · ' +
            { slack: 'Slack', googlemeet: 'Google Meet', documents: 'Span documents' }[c.app],
          row: index.get(c.subjectId ?? ''),
          claim: c,
        }
    }),
  )
  for (const fact of facts) if (fact) updates.push(fact)
  return { visit: { rows, at, limited }, updates }
}
