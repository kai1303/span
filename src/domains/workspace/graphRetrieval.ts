import type { Claim } from './knowledge.ts'
import type { Connection, Entry } from './knowledgeMap.ts'
import type { Model } from './knowledgeTrace.ts'

// Search only the approved projection. A source is evidence for a statement,
// never a path between all the statements that happen to occur in that source.
const provenance = new Set([
  'mentionedIn',
  'postedIn',
  'transcriptOf',
  'discussedIn',
  'hasParticipant',
  'sourcedFrom',
])
const dependency = new Set([
  'calls',
  'dependsOn',
  'blockedBy',
  'usesDatabase',
  'usesCloudResource',
  'runsOn',
  'implementedIn',
  'usesCache',
  'requiresExternal',
  'consumesFrom',
  'publishesTo',
  'scheduledOn',
  'inVpc',
  'dnsTarget',
  'forwardsTraffic',
  'comprisesMicroservice',
])
const ownership = new Set(['maintains', 'maintainsResource', 'responsibleFor', 'ownedBy'])
const stop = new Set(
  'the and for this that are from what which where when how who why was were have has can would could will with does did about into our any all across show give tell find list explain related connected known using use need more their these those before after team teams member owns own owner owners responsible maintain maintains work service services api apis details documents document messages slack meeting meetings transcripts knowledge graph workspace project projects risk risks topics overview recent issues decisions dependencies impact recurring themes common main summarize highlights sources incidents outages failures repositories decisions blockers summary major key trends most important discussed span'.split(
    ' ',
  ),
)
const words = (s: string) => s.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []
const relation = (e: Connection) => e.predicate ?? e.relation!
const type = (e: Entry) => e.row?.kind ?? e.type

export type Retrieval = {
  mode: 'Related' | 'Overview'
  root: string
  links: Set<Connection>
  partial: boolean
  groups?: number
  matched?: number
  preferred: Map<Connection, Claim>
}

type Hit = { edge: Connection; score: number; proof?: Claim }

// Inverse document frequency favors distinctive terms in the user's question.
// A quote and its title are scored together, never concatenated across providers.
function rank(model: Model, edges: Connection[], question: string): Hit[] {
  const terms = [...new Set(words(question).filter((w) => !stop.has(w)))].slice(0, 16)
  if (!terms.length) return []
  const counts = new Map<string, number>()
  const match = (text: string) => {
    const tokens = new Set(words(text))
    return terms.filter((w) => tokens.has(w))
  }
  const docs = edges.map((edge) => {
    const names = [edge.from, edge.to].flatMap((id) => {
      const e = model.entries.get(id)!
      return [e.label, ...(e.aliases ?? [])]
    })
    const labels = match(names.join(' '))
    const quotes = edge.evidence.map((proof) => ({
      proof,
      tokens: match([proof.title, proof.quote].join(' ')),
    }))
    for (const term of new Set([...labels, ...quotes.flatMap((q) => q.tokens)]))
      counts.set(term, (counts.get(term) ?? 0) + 1)
    return { edge, labels, quotes }
  })
  function weight(tokens: string[]) {
    return tokens.reduce((n, t) => n + Math.log(1 + (docs.length + 1) / (counts.get(t)! + 1)), 0)
  }
  return docs
    .flatMap(({ edge, labels, quotes }) => {
      const best = quotes.sort((a, b) => weight(b.tokens) - weight(a.tokens))[0]
      const matches = new Set([...labels, ...(best?.tokens ?? [])])
      if (!matches.size || (matches.size === 1 && terms.length > 1 && [...matches][0].length < 5)) return []
      return [{ edge, score: weight([...matches]) + weight(labels) * 0.5, proof: best?.proof }]
    })
    .sort((a, b) => b.score - a.score)
}

// A named lifecycle has its own traversal. Rank competing citations only along
// that path instead of scoring unrelated changes and discarding the traversal.
export function lifecycleEvidence(
  model: Model,
  question: string,
  root: string,
  links: Set<Connection>,
): Retrieval {
  const preferred = new Map<Connection, Claim>()
  const competing = [...links].filter((edge) => edge.evidence.length > 1)
  for (const hit of rank(model, competing, question)) if (hit.proof) preferred.set(hit.edge, hit.proof)
  return { mode: 'Related', root, links, preferred, partial: links.size >= 24 }
}

// Preserve unbound quotes as text evidence without inventing endpoint identities.
export function matchingExcerpts(claims: Claim[], question: string) {
  const terms = [...new Set(words(question).filter((w) => !stop.has(w)))].slice(0, 16)
  if (!terms.length) return new Set<string>()
  const scored = claims
    .map((c) => {
      const tokens = new Set(words([c.quote, c.title].join(' ')))
      return { id: c.id, score: terms.filter((t) => tokens.has(t)).length }
    })
    .filter((c) => c.score >= Math.min(2, terms.length))
    .sort((a, b) => b.score - a.score)
  return new Set(scored.map((c) => c.id))
}

// Sample different connected groups before filling the remaining evidence
// slots. The count describes matched groups, not all topics in the workspace.
function overview(hits: Hit[], preferred: Retrieval['preferred']): Retrieval {
  const parent = new Map<string, string>()
  function root(id: string): string {
    const path = []
    while (parent.has(id)) {
      path.push(id)
      id = parent.get(id)!
    }
    for (const p of path) parent.set(p, id)
    return id
  }
  for (const { edge } of hits) {
    const a = root(edge.from),
      b = root(edge.to)
    if (a !== b) parent.set(a, b)
  }
  const groups = new Map<string, Hit[]>()
  for (const hit of hits) {
    const id = root(hit.edge.from)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(hit)
  }
  const ranked = [...groups.values()].sort((a, b) => b[0].score - a[0].score || b.length - a.length)
  const links = new Set<Connection>()
  for (let i = 0; links.size < Math.min(5, hits.length); i++) {
    for (const group of ranked) {
      if (group[i]) links.add(group[i].edge)
      if (links.size === 5) break
    }
  }
  return {
    mode: 'Overview',
    root: hits[0].edge.from,
    links,
    partial: links.size < hits.length,
    groups: groups.size,
    matched: hits.length,
    preferred,
  }
}

const intents: [RegExp, string[]][] = [
  [
    /\b(who|owners?|owns?|teams?|responsible|maintain\w*)\b/i,
    ['team', 'department', 'person', 'stakeholder', 'role'],
  ],
  [/\b(incident\w*|outage\w*|failures?)\b/i, ['incident']],
  [/\b(decisions?|decided)\b/i, ['decision']],
  [/\b(risks?|blockers?)\b/i, ['risk']],
  [/\b(repo\w*|codebase)\b/i, ['repository']],
  [/\b(projects?|initiatives?)\b/i, ['project', 'strategy']],
  [/\b(services?|component\w*)\b/i, ['service', 'component']],
  [/\bmicroservices?\b/i, ['microservice']],
  [/\bqueues?\b/i, ['queue']],
  [/\bcaches?\b/i, ['cache']],
  [/\bdata flows?\b/i, ['data flow']],
  [/\bexternal dependenc(?:y|ies)\b/i, ['external dependency']],
  [/\bpods?\b/i, ['pod']],
  [/\bcontainers?\b/i, ['container']],
  [/\bnodes?\b/i, ['node']],
  [/\bvpcs?\b/i, ['vpc']],
  [/\bdns\b/i, ['dns']],
  [/\bload balancers?\b/i, ['load balancer']],
  [/\bslos?\b/i, ['slo']],
  [/\bslas?\b/i, ['sla']],
  [/\berror budgets?\b/i, ['error budget']],
  [/\broot causes?\b/i, ['root cause']],
  [/\bpostmortems?\b/i, ['postmortem']],
  [/\bon[- ]call\b/i, ['on-call rotation']],
  [/\b(database\w*|environment\w*)\b/i, ['database', 'environment']],
  [/\b(deploy\w*|production|ship\w*|releases?)\b/i, ['deployment', 'release', 'artifact']],
  [/\b(prs?|pull requests?|commits?|reviews?)\b/i, ['pull request', 'commit', 'code review']],
  [/\b(tests?|testing|qa|defects?|regressions?)\b/i, ['test run', 'test case', 'defect', 'regression']],
  [/\b(builds?|pipelines?)\b/i, ['build', 'pipeline']],
  [/\b(requirements?|features?|stories)\b/i, ['requirement', 'feature', 'user story']],
  [/\b(objectives?|goals?)\b/i, ['objective']],
]
const broad =
  /\b(across (?:the |our )?(?:workspace|teams|projects|sources|documents|slack|meetings)|recurring|common themes|main themes|knowledge overview|workspace overview)\b/i
const impact =
  /\b(impact\w*|downstream|blast radius|affect\w*|depend\w* on|rel(?:y|ies) on|break\w*|if (?:we )?(?:change|remove|replace)\w*|callers?|consum\w*|uses?|calls?)\b/i
const upstream = /\b(upstream|dependencies of|(?:does|do) .+ (?:depend on|rely on|use|call))\b/i
const terminal = new Set([
  'person',
  'stakeholder',
  'document',
  'meeting',
  'conversation',
  'channel',
  'transcript',
  'message',
])

export function retrieveGraph(model: Model, question: string, anchor?: string): Retrieval | undefined {
  const entry = (id: string) => model.entries.get(id)!
  if (
    anchor &&
    entry(anchor)?.row &&
    !/\b(teams?|who|own\w*|maintain\w*|impact\w*|related|relat\w*|connected|risk\w*|responsible|depend\w*|affect\w*|block\w*|upstream|downstream|call\w*|use\w*|implement\w*|services?|repositories|production|lifecycle|deploy\w*|ship\w*|releases?|tests?|commits?|pull requests?|builds?|requirements?|components?|decisions?|objectives?|microservices?|queues?|caches?|data flows?|pods?|containers?|nodes?|vpcs?|dns|load balancers?|sl[oa]s?|error budgets?|root causes?|postmortems?|on[- ]call)\b/i.test(
      question,
    )
  )
    return
  const edges = model.links.filter(
    (e) => e.relation && !provenance.has(relation(e)) && !entry(e.from).source && !entry(e.to).source,
  )
  const preferred = new Map<Connection, Claim>()
  const hits = rank(model, edges, question)
  for (const h of hits) if (h.proof) preferred.set(h.edge, h.proof)
  const targets = new Set(intents.flatMap(([test, types]) => (test.test(question) ? types : [])))
  const relevant = (id: string) => targets.has(type(entry(id)))
  if (!anchor && broad.test(question)) {
    const specific = /\b(incidents?|decisions?|risks?|projects?|repositories|services?)\b/i.test(
      question.split(/\bacross\b/i)[0],
    )
    const thematic = words(question).some((w) => !stop.has(w))
    const candidates = (thematic ? hits : edges.map((edge) => ({ edge, score: 0 }))).filter(
      ({ edge }) => edge.evidence.length && (!specific || relevant(edge.from) || relevant(edge.to)),
    )
    if (candidates.length) return overview(candidates, preferred)
    return
  }
  const seed = anchor ? undefined : hits.find((h) => h.edge.evidence.length || h.edge.observation)
  const root = anchor ?? seed?.edge.from
  if (!root || !model.entries.has(root) || entry(root).source || entry(root).claim) return
  // “On-call” asks about rotation coverage, not the callers of a service.
  const direction = question.replace(/\bon[- ]call\b/gi, '').replace(/\bexternal dependenc(?:y|ies)\b/gi, '')
  const reverse = impact.test(direction) && !upstream.test(direction)
  const directed = reverse || upstream.test(direction)
  const owners = /\b(who|owners?|owns?|teams?|responsible|maintain\w*)\b/i.test(question)
  const department = /\bdepartments?\b/i.test(question)
  const scores = new Map(hits.map((h) => [h.edge, h.score]))
  const index = new Map<string, Connection[]>()
  for (const edge of edges)
    for (const id of [edge.from, edge.to]) {
      if (!index.has(id)) index.set(id, [])
      index.get(id)!.push(edge)
    }
  const candidates: { path: Connection[]; score: number }[] = []
  const queue: { id: string; path: Connection[]; ownerOnly?: boolean }[] = [{ id: root, path: [] }]
  const seen = new Set([root])
  if (seed) {
    candidates.push({ path: [seed.edge], score: 100 })
    queue.push({ id: seed.edge.to, path: [seed.edge] })
    seen.add(seed.edge.to)
  }
  // A direct infrastructure lookup should not pull in every workload on the
  // same node, or the caches and on-call rotations of neighboring services.
  const publishes = /\bpublish\w*\b/i.test(question)
  const consumes = /\bconsum\w*\b/i.test(question)
  const direct =
    !!anchor &&
    !/\b(impact\w*|upstream|downstream|blast radius|depend\w*|indirect\w*|chain|path)\b/i.test(direction) &&
    (index.get(root) ?? []).some(
      (edge) => edge.observation && edge.predicate && relevant(edge.from === root ? edge.to : edge.from),
    )
  for (const { id, path, ownerOnly } of queue) {
    if (path.length >= 3 || (path.length && terminal.has(type(entry(id))))) continue
    for (const edge of index.get(id) ?? []) {
      const incoming = edge.to === id
      const next = incoming ? edge.from : edge.to
      const predicate = relation(edge)
      // Follow a maintainer to its department without traversing its other services.
      if (ownerOnly && (incoming || predicate !== 'partOf')) continue
      if (seen.has(next)) continue
      if (direct && !relevant(next)) continue
      if (direct && publishes !== consumes && predicate === (publishes ? 'consumesFrom' : 'publishesTo'))
        continue
      const owner = ownership.has(predicate) && (predicate === 'ownedBy' ? !incoming : incoming)
      if (directed && !direct && !ownerOnly) {
        const chain = dependency.has(predicate) && reverse === incoming
        if (!chain && !(owners && owner && path.length)) continue
      }
      const steps = [...path, edge]
      const score =
        (department && type(entry(next)) === 'department' ? 20 : 0) +
        (relevant(next) ? 12 : 0) +
        (owners && owner ? 8 : 0) +
        (scores.get(edge) ?? 0) +
        (directed ? 5 : 0) -
        steps.length
      if (score > 0 || steps.length === 1) candidates.push({ path: steps, score })
      seen.add(next)
      if (owner && department && type(entry(next)) === 'team')
        queue.push({ id: next, path: steps, ownerOnly: true })
      if (
        !ownerOnly &&
        !direct &&
        !owner &&
        predicate !== 'memberOf' &&
        (predicate !== 'partOf' || relevant(next))
      )
        queue.push({ id: next, path: steps })
    }
  }
  if (!candidates.length && !directed) return
  candidates.sort((a, b) => b.score - a.score)
  const links = new Set<Connection>()
  let partial = false
  for (const { path, score } of candidates) {
    if (score <= 0 && candidates[0].score > 0) continue
    const merged = new Set([...links, ...path])
    if (merged.size > 8 || [...merged].filter((e) => e.evidence.length).length > 5) {
      partial = true
      continue
    }
    for (const edge of path) links.add(edge)
  }
  return { mode: 'Related', root, links, partial, preferred }
}

// Re-resolve a domain or branch on send, across the complete approved projection. Give
// different members a turn before filling the trace with a single hub's edges.
export function groupEvidence(
  model: Model,
  group: { domain: string; branch?: string },
  scope?: ReadonlySet<string>,
) {
  const members = model.all.filter(
    (e) =>
      e.group === group.domain && (!group.branch || e.branch === group.branch) && (!scope || scope.has(e.id)),
  )
  if (!members.length) {
    const kind = group.branch ? 'branch' : 'domain'
    throw Error(
      'This ' + kind + ' is no longer available. Choose another ' + kind + ' on the graph and try again.',
    )
  }
  const ids = new Set(members.map((e) => e.id))
  // The model is sorted by branch. Reserve a place for each before filling the sample.
  const representatives = new Map<string, Entry>()
  if (!group.branch) {
    for (const member of members) {
      if (!representatives.has(member.branch)) representatives.set(member.branch, member)
      if (representatives.size === 8) break
    }
  }
  const sample = [...new Set([...representatives.values(), ...members.slice(0, 8)])].slice(0, 8)
  const pending = new Set(sample.map((e) => e.id))
  const links = new Set<Connection>()
  const extra: Connection[] = []
  let total = 0
  for (const edge of model.links) {
    if (!ids.has(edge.from) && !ids.has(edge.to)) continue
    if (!edge.relation && !(ids.has(edge.from) && model.entries.get(edge.from)?.claim)) continue
    total++
    if (pending.has(edge.from) || pending.has(edge.to)) {
      links.add(edge)
      pending.delete(edge.from)
      pending.delete(edge.to)
    } else if (extra.length < 8) extra.push(edge)
  }
  for (const edge of extra) if (links.size < 8) links.add(edge)
  return { members, sample, links, total }
}
