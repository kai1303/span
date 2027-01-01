import { personalGraph } from './personalGraph.ts'
import { names, type Kind, type RecordItem } from '../../workspace.ts'
import type { Definition, Knowledge, Pattern } from './knowledge.ts'
import { graphTypeName, graphTypes, signatures, graphSignature } from './graphSchema.ts'
import { knowledgeGraph, type Relation } from './knowledgeGraph.ts'
import { branches, knowledgeMap, recordDomain, visibleKnowledge } from './knowledgeMap.ts'
import { usableClaims } from './reviewedKnowledge.ts'

const predicates: Record<Exclude<Relation, 'custom'>, [string, string]> = {
  inProject: ['In project', 'Record → Project'],
  ownedBy: ['Owned by', 'Record → Owner'],
  hasParticipant: ['Has participant', 'Record → Participant'],
  supports: ['Supports', 'Record → Objective'],
  sourcedFrom: ['Sourced from', 'Record → Source'],
  dependsOn: ['Depends on', 'Service or work item → Dependency'],
  deployedTo: ['Deployed to', 'Deployment → Service'],
  affects: ['Affects', 'Incident → Service'],
  causedBy: ['Caused by', 'Incident → Deployment'],
  fixes: ['Fixes', 'Deployment → Incident'],
  blockedBy: ['Blocked by', 'Work item → Blocker'],
  committedTo: ['Committed to', 'Person → Action'],
  proposed: ['Proposed', 'Person or team → Proposal'],
  decided: ['Decided', 'Person or team → Decision'],
}

export const typeName = (kind: string) => {
  const name = Object.hasOwn(branches, kind) ? names[kind as Kind] : kind
  return graphTypeName(name)
}

export function signature(p: Pattern) {
  return [typeName(p.from), p.verb, typeName(p.to)].join(' ')
}

export type CatalogRow = {
  id: string
  label: string
  detail: string
  samples: { id: string; label: string }[]
  pairs?: Map<string, number>
  signature?: string
  definition?: Definition
}

export function catalog(
  items: RecordItem[],
  knowledge?: Knowledge,
  model = personalGraph(knowledgeMap(items, knowledge?.claims ?? []), items),
) {
  const definitions = knowledge?.ontology ?? []
  const certified = definitions.filter((d) => d.status === 'certified')
  const visible = visibleKnowledge(items)
  const claims = usableClaims(visible, knowledge?.claims ?? [])
  const graph = knowledgeGraph(visible)
  const samplesByType = new Map<string, typeof model.all>()
  for (const e of model.all) {
    if (e.claim) continue
    const kind = e.row?.kind ?? e.privateKind ?? e.type
    const samples = samplesByType.get(kind)
    if (samples) samples.push(e)
    else samplesByType.set(kind, [e])
  }
  const kinds = new Set([
    ...samplesByType.keys(),
    ...Object.keys(branches),
    ...graphTypes.keys(),
    ...certified.flatMap((d) => [d.pattern.from, d.pattern.to]),
  ])
  const entities: CatalogRow[] = [...kinds].map((kind) => {
    const group =
      graphTypes.get(kind) ?? (Object.hasOwn(branches, kind) ? recordDomain(kind as Kind) : undefined)
    const samples = samplesByType.get(kind) ?? []
    return {
      id: kind,
      label: typeName(kind),
      detail: group ?? samples[0]?.group ?? 'Certified type',
      samples,
    }
  })
  const relationships: CatalogRow[] = Object.entries(predicates).map(([id, [label, detail]]) => ({
    id,
    label,
    detail,
    samples: [],
  }))
  const describe = (keys: string[]) => keys.map((k) => (k === '*' ? 'Any entity' : typeName(k))).join(', ')
  for (const r of signatures) {
    const label = r.id.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase())
    relationships.push({
      id: r.id,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      detail: describe(r.from.slice(0, 1)) + ' → ' + describe(r.to.slice(0, 1)),
      signature:
        r.id === 'alsoKnownAs'
          ? 'Use the same type for both names. Supported types include ' +
            describe(r.from) +
            '. Matches ' +
            [r.verb, ...r.aliases].join(', ')
          : describe(r.from) +
            ' → ' +
            describe(r.to) +
            (r.sameType ? ' (same type)' : '') +
            ' · Matches ' +
            [r.verb, ...r.aliases].join(', '),
      samples: [],
    })
  }
  const byId = new Map(relationships.map((r) => [r.id, r]))
  for (const row of visible) {
    for (const edge of graph.edges(row.id)) {
      if (edge.from !== row.id) continue
      const target = graph.records.get(edge.to)!
      const relation = byId.get(edge.relation)!
      const pairs = (relation.pairs ??= new Map<string, number>())
      const pair = typeName(row.kind) + ' → ' + typeName(target.kind)
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
      relation.samples.push({ id: row.id, label: row.title + ' → ' + target.title })
    }
  }
  for (const edge of model.links) {
    if (!edge.predicate) continue
    const relationship = byId.get(edge.predicate)
    if (!relationship) continue
    const a = model.entries.get(edge.from)!,
      b = model.entries.get(edge.to)!
    relationship.samples.push({
      id: edge.evidence.length ? 'evidence:' + edge.evidence[0].id : edge.from,
      label: a.label + ' → ' + b.label,
    })
  }
  for (const c of claims) {
    const id = c.definition?.builtin === 'alsoKnownAs' ? 'alsoKnownAs' : c.relation
    byId.get(id)?.samples.push({ id: 'evidence:' + c.id, label: c.subject + ' → ' + c.object })
  }
  const discovery: CatalogRow[] = definitions.map((d) => ({
    id: d.id,
    label: signature(d.pattern),
    detail: d.status === 'certified' && d.history.at(-1)?.automatic ? 'Auto-certified' : d.status,
    samples: d.examples.map((c) => ({ id: c.id, label: c.quote })),
    definition: d,
  }))
  const rank = { pending: 0, certified: 1, dismissed: 2 }
  discovery.sort(
    (a, b) => rank[a.definition!.status] - rank[b.definition!.status] || b.samples.length - a.samples.length,
  )
  for (const row of discovery)
    if (row.definition?.status === 'certified' && !graphSignature(row.definition.pattern)) {
      relationships.push({
        ...row,
        detail: 'Certified relationship',
        samples: row.definition.examples
          .filter((c) => model.entries.has('evidence:' + c.id))
          .map((c) => ({ id: 'evidence:' + c.id, label: c.subject + ' → ' + c.object })),
      })
    }
  for (const rows of [entities, relationships])
    rows.sort((a, b) => b.samples.length - a.samples.length || a.label.localeCompare(b.label))
  return { Entities: entities, Relationships: relationships, Discovery: discovery }
}
