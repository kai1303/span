import { lifecycleEvidence, type Retrieval } from './graphRetrieval.ts'
import type { Connection } from './knowledgeMap.ts'
import type { Model } from './knowledgeTrace.ts'

const incoming = new Set([
  'maintains',
  'responsibleFor',
  'publishesTo',
  'consumesFrom',
  'reviewsIncident',
  'fixes',
])
const outgoing = new Set([
  'affects',
  'causedBy',
  'incidentCause',
  'deployedTo',
  'scheduledOn',
  'containsContainer',
  'runsService',
  'ownedBy',
  'supports',
  'partOf',
])
const indexes = new WeakMap<Connection[], Map<string, Connection[]>>()

function operationalIndex(links: Connection[]) {
  const existing = indexes.get(links)
  if (existing) return existing
  const index = new Map<string, Connection[]>()
  for (const edge of links) {
    if (!edge.relation) continue
    const relation = edge.predicate ?? edge.relation
    if (!incoming.has(relation) && !outgoing.has(relation)) continue
    const id = incoming.has(relation) ? edge.to : edge.from
    const group = index.get(id)
    if (group) group.push(edge)
    else index.set(id, [edge])
  }
  indexes.set(links, index)
  return index
}

// Follow only the directed relations needed for each question. A shared team,
// worker or service must not become a bridge to unrelated workloads.
export function operationalEvidence(model: Model, question: string, roots: string[]): Retrieval | undefined {
  if (
    !roots.length ||
    roots.length > 4 ||
    /\b(upstream|downstream|blast radius|impact\w*|depend\w*|indirect\w*|path)\b/i.test(question)
  )
    return
  const kind = (id: string) => model.entries.get(id)?.type
  const kinds = roots.map(kind)
  const hasQueue = kinds.includes('queue')
  const namesDeployment = kinds.includes('deployment')
  const incidents = kinds.includes('incident') && kinds.every((k) => k === 'incident' || k === 'deployment')
  const infra = kinds.every((k) => k === 'queue' || k === 'pod' || k === 'container')
  const compare = roots.length > 1 && kinds.every((k) => k === 'project' || k === 'service')
  const department = /\bdepartments?\b/i.test(question)
  const teams = department || /\b(teams?|maintain\w*|responsible)\b/i.test(question)
  // A maintainer question needs team links. Individual owners can displace
  // those links when several queues share a consumer.
  const owners = /\b(owners?|owns?|owned)\b/i.test(question) || (!teams && /\bwho\b/i.test(question))
  const services = teams || owners || /\bservices?\b/i.test(question)
  if (incidents) {
    if (!/\b(caus\w*|deploy\w*|versions?|fix\w*|recover\w*|postmortems?)\b/i.test(question)) return
  } else if (infra) {
    if (!services || /\b(namespace|cluster|workload|sl[ao]|cache|database)s?\b/i.test(question)) return
  } else if (!compare || !(teams || owners)) return

  const publishers = /\bpublish\w*\b/i.test(question)
  const consumers = /\bconsum\w*\b/i.test(question)
  const directions = operationalIndex(model.links)
  const paths = roots.map((root) => {
    const links = new Set<Connection>()
    const pending = new Set([root])
    for (const id of pending) {
      const take = (relation: string, expand = false) => {
        for (const edge of directions.get(id) ?? []) {
          if ((edge.predicate ?? edge.relation) !== relation) continue
          const target = edge.from === id ? edge.to : edge.from
          const entry = model.entries.get(target)
          if (!entry || entry.claim || entry.source) continue
          links.add(edge)
          if (expand) pending.add(target)
        }
      }
      switch (kind(id)) {
        case 'incident':
          if (services || /\baffect\w*\b/i.test(question)) take('affects', teams || owners)
          if (namesDeployment || /\b(causal|caused|deploy\w*|versions?)\b/i.test(question)) take('causedBy')
          if (/\bcaus\w*\b/i.test(question)) take('incidentCause')
          if (/\b(recover\w*|fix\w*|resolv\w*|mitigat\w*)\b/i.test(question)) take('fixes')
          if (/\b(postmortems?|review\w*)\b/i.test(question)) take('reviewsIncident')
          break
        case 'deployment':
          take('deployedTo')
          break
        case 'queue':
          if (publishers || !consumers) take('publishesTo', true)
          if (consumers || !publishers) take('consumesFrom', true)
          break
        case 'pod':
          if (/\b(nodes?|host\w*|schedul\w*|where)\b/i.test(question)) take('scheduledOn')
          take('containsContainer', true)
          break
        case 'container':
          take('runsService', true)
          break
        case 'project':
        case 'service':
          if (teams || owners) take(kind(id) === 'project' ? 'responsibleFor' : 'maintains', department)
          if (owners) take('ownedBy')
          if (/\b(objectives?|goals?)\b/i.test(question)) take('supports')
          break
        case 'team':
          take('partOf')
      }
    }
    return [...links]
  })
  // Interleave roots before truncation, preserving the proof order per root.
  if (paths.some((path) => !path.length)) return
  const links = new Set<Connection>()
  // Queue fan-out can require three edges per service (direction, team, owner).
  // Keep the existing citation and serialized context limits.
  const limit = teams && owners && hasQueue ? 12 : 8
  let cited = 0
  let partial = false
  for (let n = 0; paths.some((path) => path[n]); n++) {
    for (const path of paths) {
      const edge = path[n]
      if (!edge || links.has(edge)) continue
      if (links.size === limit || (edge.evidence.length && cited === 5)) {
        partial = true
        path.length = n
        continue
      }
      if (edge.evidence.length) cited++
      links.add(edge)
    }
  }
  return { ...lifecycleEvidence(model, question, roots[0], links), partial }
}
