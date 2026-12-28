import { names, type RecordItem } from '../../workspace.ts'
import { reportable } from '../insights/privacy.ts'
import { claimRelation, type Claim } from './knowledge.ts'
import { knowledgeGraph, type Relation } from './knowledgeGraph.ts'
import { graphDomains, graphTypes, graphSignature } from './graphSchema.ts'
import { communicationSource } from './communication.ts'
import { usableClaims } from './reviewedKnowledge.ts'

export const domains = ['Delivery', 'Operations', 'Strategy', 'People', ...graphDomains] as const
export type Domain = (typeof domains)[number]
export type Entry = {
  id: string
  label: string
  group: Domain
  branch: string
  type: string
  row?: RecordItem
  aliases?: string[]
  source?: boolean
  claim?: Claim
}
export type Connection = {
  from: string
  to: string
  predicate?: string
  relation?: Relation
  labels: [string, string]
  evidence: Claim[]
}

const sources = { slack: 'Slack', googlemeet: 'Google Meet', documents: 'Span documents' }

export const relationshipLabels: Record<Relation, [string, string]> = {
  custom: ['Related to', 'Related to'],
  blockedBy: ['Blocked by', 'Blocks'],
  committedTo: ['Committed to', 'Commitment from'],
  proposed: ['Proposed', 'Proposed by'],
  decided: ['Decided', 'Decided by'],
  inProject: ['Project', 'Includes'],
  supports: ['Objective', 'Supported by'],
  ownedBy: ['Owner', 'Owns'],
  hasParticipant: ['Participant', 'Participates in'],
  sourcedFrom: ['Source', 'Source for'],
  dependsOn: ['Depends on', 'Required by'],
  deployedTo: ['Deployed to', 'Deployment'],
  affects: ['Affected service', 'Incident'],
  causedBy: ['Caused by', 'Caused'],
  fixes: ['Fixes', 'Fixed by'],
}

export function visibleKnowledge(items: RecordItem[]) {
  return [...reportable(items), ...items.filter((row) => row.kind === 'person')]
}

function domain(row: RecordItem): Domain {
  if (['service', 'deployment', 'incident'].includes(row.kind)) return 'Operations'
  if (['person', 'stakeholder', 'meeting'].includes(row.kind)) return 'People'
  if (['objective', 'strategy', 'budget', 'metric'].includes(row.kind)) return 'Strategy'
  return 'Delivery'
}
export const branches: Partial<Record<RecordItem['kind'], string>> = {
  project: 'Projects',
  issue: 'Tasks',
  document: 'Documents',
  link: 'Links',
  person: 'Team',
  stakeholder: 'Partners',
  meeting: 'Meetings',
  risk: 'Risks',
  commitment: 'Commitments',
  decision: 'Decisions',
  service: 'Services',
  deployment: 'Deployments',
  incident: 'Incidents',
  objective: 'Objectives',
  budget: 'Budget',
  strategy: 'Initiatives',
  metric: 'Metrics',
}

export function conceptId(type: string, label: string) {
  return 'concept:' + JSON.stringify([type, label.trim().replace(/\s+/g, ' ').toLowerCase()])
}

export function knowledgeMap(items: RecordItem[], raw: Claim[]) {
  const visible = visibleKnowledge(items)
  const claims = usableClaims(visible, raw)
  const graph = knowledgeGraph(visible, claims)
  const entries = new Map<string, Entry>()
  const links: Connection[] = []
  const assertions = new Map<string, Connection>()
  const key = (from: string, to: string, relation: Relation, verb?: string) =>
    JSON.stringify([from, to, relation, verb])
  const neighbors = new Map<string, { label: string; id: string }[]>()
  function connect(from: string, to: string, labels: [string, string], relation?: Relation) {
    const [outgoing, incoming] = labels
    const link: Connection = { from, to, labels, relation, evidence: [] }
    links.push(link)
    if (relation) assertions.set(key(from, to, relation, relation === 'custom' ? outgoing : undefined), link)
    neighbors.get(from)!.push({ id: to, label: outgoing })
    neighbors.get(to)!.push({ id: from, label: incoming })
    return link
  }
  for (const row of visible) {
    const parent =
      row.deployment?.serviceId || row.incident?.serviceId || (domain(row) === 'Delivery' && row.projectId)
    const branch = (parent && graph.records.get(parent)?.title) || branches[row.kind] || names[row.kind]
    entries.set(row.id, {
      id: row.id,
      label: row.title || 'Untitled ' + names[row.kind],
      type: names[row.kind],
      group: domain(row),
      branch,
      row,
    })
    neighbors.set(row.id, [])
  }
  for (const row of visible) {
    for (const { from, to, relation, pattern } of graph.edges(row.id)) {
      if (from === row.id)
        connect(
          from,
          to,
          pattern ? [pattern.verb, '← ' + pattern.verb] : relationshipLabels[relation],
          relation,
        )
    }
  }
  // Novel classes exist only in this projection. Never synthesize or rebind a workspace record.
  function entity(type: string, label: string, group: Domain, sourceKey?: string) {
    if (Object.hasOwn(branches, type)) return
    const id = sourceKey ? 'source:' + JSON.stringify([type, sourceKey]) : conceptId(type, label)
    const builtin = graphTypes.get(type)
    if (!entries.has(id)) {
      entries.set(id, {
        id,
        label,
        type,
        group: builtin ?? group,
        branch: type === 'api' ? 'API' : type[0].toUpperCase() + type.slice(1),
        source: !!sourceKey,
      })
      neighbors.set(id, [])
    }
    return id
  }
  function sourceLink(from: string, to: string, predicate: string, verb: string, claim: Claim) {
    const link =
      assertions.get(key(from, to, 'custom', verb)) ?? connect(from, to, [verb, '← ' + verb], 'custom')
    link.predicate = predicate
    if (!link.evidence.includes(claim)) link.evidence.push(claim)
  }
  for (const claim of claims) {
    const id = 'evidence:' + claim.id
    const primary = entries.get(claim.subjectId || claim.objectId || '')
    const group = primary?.group ?? 'Delivery'
    const p = claim.pattern
    const from = claim.subjectId ?? (p && entity(p.from, claim.canonicalSubject ?? claim.subject, group))
    const to = claim.objectId ?? (p && entity(p.to, claim.canonicalObject ?? claim.object, group))
    for (const [anchor, name] of [
      [from, claim.subject],
      [to, claim.object],
    ] as const) {
      const e = anchor && entries.get(anchor)
      if (e && !e.row && name.toLowerCase() !== e.label.toLowerCase() && !e.aliases?.includes(name))
        (e.aliases ??= []).push(name)
    }
    if (from && to && from !== to) {
      let link = assertions.get(key(from, to, claim.relation, p?.verb))
      if (!link && p) link = connect(from, to, [p.verb, '← ' + p.verb], 'custom')
      if (link && p) link.predicate = graphSignature(p)?.id
      link?.evidence.push(claim)
    }
    const origin = communicationSource(claim)
    let message: string | undefined
    if (origin) {
      message = entity(origin.type, origin.label, 'Communication', origin.key)!
      for (const anchor of new Set([from, to]))
        if (anchor) sourceLink(anchor, message, 'mentionedIn', 'is mentioned in', claim)
      const thread = origin.conversation
      const conversation = thread && entity('conversation', thread.label, 'Communication', thread.key)
      if (conversation) {
        if (origin.type === 'transcript')
          sourceLink(message, conversation, 'transcriptOf', 'is a transcript of', claim)
        else sourceLink(message, conversation, 'postedIn', 'was posted in', claim)
      }
      if (origin.channel) {
        const channel = entity('channel', origin.channel.label, 'Communication', origin.channel.key)!
        sourceLink(conversation || message, channel, 'postedIn', 'was posted in', claim)
      }
    }
    const anchors = new Set([
      message,
      from,
      to,
      claim.app === 'documents' ? claim.url.slice('#/documents/'.length) : undefined,
    ])
    const label = [claim.subject, claimRelation(claim), claim.object].join(' ')
    entries.set(id, {
      id,
      label,
      branch: sources[claim.app],
      group: origin ? 'Communication' : (primary?.group ?? entries.get(from ?? '')?.group ?? 'Knowledge'),
      type: sources[claim.app],
      claim,
    })
    neighbors.set(id, [])
    for (const anchor of anchors)
      if (anchor && entries.has(anchor)) connect(id, anchor, ['Mentions', 'Evidence'])
  }
  const all = [...entries.values()].sort(
    (a, b) =>
      domains.indexOf(a.group) - domains.indexOf(b.group) ||
      a.branch.localeCompare(b.branch) ||
      a.label.localeCompare(b.label),
  )
  // Build searchable text once. Include approved vocabulary and both directions of each link.
  const terms = new Map(
    all.map((e) => [
      e.id,
      [
        e.label,
        ...(e.aliases ?? []),
        e.branch,
        e.group,
        e.type,
        e.claim?.quote,
        e.claim?.title,
        e.claim?.pattern?.from,
        e.claim?.pattern?.to,
        ...(e.claim?.definition?.aliases ?? []),
        ...neighbors.get(e.id)!.map((n) => n.label),
      ],
    ]),
  )
  for (const link of links) {
    const aliases = link.evidence.flatMap((c) => c.definition?.aliases ?? [])
    if (aliases.length) for (const id of [link.from, link.to]) terms.get(id)!.push(...aliases)
  }
  const searchIndex = new Map([...terms].map(([id, words]) => [id, words.join(' ').toLowerCase()]))
  return { entries, all, links, neighbors, searchIndex, edges: graph.edges, claims }
}

export function mapWindow(
  model: ReturnType<typeof knowledgeMap>,
  matches: Entry[],
  selected?: string,
  priority: readonly string[] = [],
) {
  // Keep the SVG and pairwise layout bounded. Explorer and search cover every record.
  const limit = 180
  const ids = new Set<string>()
  const ranked =
    matches.length > limit
      ? [...matches].sort((a, b) => model.neighbors.get(b.id)!.length - model.neighbors.get(a.id)!.length)
      : matches
  if (selected && model.entries.has(selected)) {
    ids.add(selected)
    const adjacent = new Set(model.neighbors.get(selected)!.map((n) => n.id))
    // Preserve already-visible neighbors when the degree itself exceeds the cap.
    for (const e of ranked) if (ids.size < limit && adjacent.has(e.id)) ids.add(e.id)
    for (const id of adjacent) if (ids.size < limit) ids.add(id)
  }
  for (const id of priority) if (ids.size < limit && model.entries.has(id)) ids.add(id)
  // Fill remaining slots without changing the ordering of the chart.
  for (const e of ranked) if (ids.size < limit) ids.add(e.id)

  return {
    nodes: model.all.filter((e) => ids.has(e.id)),
    links: model.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
  }
}
