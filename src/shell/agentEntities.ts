import { names, type RecordItem } from '../workspace.ts'
import { identifier } from '../editor/identifier.ts'
import { visibleKnowledge, knowledgeMap } from '../domains/workspace/knowledgeMap.ts'
import { traceGraph, type Model, type Trace } from '../domains/workspace/knowledgeTrace.ts'
import { retrieveGraph, type Retrieval } from '../domains/workspace/graphRetrieval.ts'
import { allowTraversal } from './agentGraph.ts'
import { scopedRows, type AgentSource } from './agentContext.ts'
import { contributorKinds } from './contributorNavigation.ts'
import { pages, routeFor } from './navigation.ts'

// Resolve both picker suggestions and submitted mentions against the current
// workspace. In particular, old draft links are not a grant to read a record.
export function mentionable(source: AgentSource) {
  const { page, item, items, role } = source
  const visible = new Set(visibleKnowledge(items))
  if (role !== 'ic' && (['health', 'reports', 'delegation'].includes(page.key) || page.memberTab)) {
    for (const r of scopedRows(source)) {
      if (
        (page.key === 'health' && r.kind === 'pulse') ||
        (page.key === 'reports' && r.kind === 'report') ||
        (page.key === 'delegation' && r.kind === 'delegation') ||
        (page.key === 'team' &&
          page.memberTab &&
          ((['growth', 'reviews', 'feedback'].includes(page.memberTab) && r.kind === 'growth') ||
            (page.memberTab === 'one-on-ones' && r.kind === 'meeting')))
      )
        visible.add(r)
    }
  }
  return items.filter(
    (r) =>
      visible.has(r) &&
      r.id !== item?.id &&
      (role !== 'ic' || contributorKinds.has(r.kind === 'link' ? 'document' : r.kind)),
  )
}

export function recordMentions(source: AgentSource) {
  return mentionable(source).map((r) => {
    const id = identifier(r)
    const href = '#/' + routeFor(r, source.page)
    return {
      id,
      title: r.title || id,
      icon: pages.find((p) => p.kind === r.kind)?.icon,
      href,
      mention: r.kind === 'issue' ? id : r.title || id,
      keywords: [names[r.kind], r.kind].join(' '),
    }
  })
}

export function resolveMentions(source: AgentSource, mentions: string[]) {
  if (!mentions.length) return []
  const allowed = new Map(mentionable(source).map((r) => ['#/' + routeFor(r, source.page), r]))
  return [...new Set(mentions.flatMap((href) => allowed.get(href) ?? []))].slice(0, 4)
}

// Match whole names only, ignore overlapping shorter names and leave
// ambiguous references unresolved. Explicit selections always take priority.
function namedEntities(model: Model, question: string) {
  const normalize = (v: string) =>
    ' ' +
    v
      .toLowerCase()
      .replace(/[^\p{L}\p{N}#+.-]+/gu, ' ')
      .replace(/[.]+$/, '')
      .trim() +
    ' '
  const text = normalize(question)
  const hits = model.all.flatMap((e) =>
    e.claim || e.source
      ? []
      : [e.label, ...(e.aliases ?? [])]
          .filter((name) => name.length >= 3 && text.includes(normalize(name)))
          .map((name) => ({ e, name: normalize(name) })),
  )
  if (hits.some((h) => hits.some((other) => h.e !== other.e && h.name === other.name))) return undefined
  return [
    ...new Set(
      hits
        .filter(({ e, name }) => !hits.some((other) => other.e !== e && other.name.includes(name)))
        .map((h) => h.e),
    ),
  ]
}

// Recompute with fresh, approved links at send time. Never rely on a quoted
// path, stale titles or adjacency supplied by the browser.
export function attachedTrace(source: AgentSource, question: string, selected: RecordItem[]) {
  if (!allowTraversal(source)) return
  const viewTrace = source.page.key === 'knowledge' && !source.item ? source.view?.trace : undefined
  const roots = source.item ? [source.item, ...selected] : selected
  let request: Trace | undefined =
    viewTrace ??
    (roots.length === 2 && /\b(path|connect\w*|relat\w*|link\w*|between)\b/i.test(question)
      ? { mode: 'Path' as const, from: roots[0].id, to: roots[1].id, people: true }
      : roots.length === 1 && /\b(downstream|blast radius|impact|what depends on)\b/i.test(question)
        ? { mode: 'Impact' as const, from: roots[0].id, people: false }
        : undefined)
  let concept = source.page.key === 'knowledge' && !source.item ? source.view?.selectedConceptId : undefined
  const hasClaims = source.claims?.some((c) => c.approved)
  const lookup = !source.view?.selectedClaimId && (hasClaims || source.page.key === 'knowledge')
  if (!request && !concept && !lookup) return
  const model = knowledgeMap(
    source.items.map((r) => (r.id === source.item?.id ? source.item : r)),
    source.claims ?? [],
  )
  let retrieval: Retrieval | undefined
  if (
    !viewTrace &&
    lookup &&
    (!request || (request.mode === 'Impact' && model.claims.some((c) => c.pattern)))
  ) {
    const named = concept ? [] : namedEntities(model, question)
    if (!named && !roots.length) return
    const candidates = concept
      ? [concept]
      : [...new Set([...roots.map((r) => r.id), ...(named ?? []).map((e) => e.id)])]
    if (candidates.length === 2 && /\b(path|connect\w*|relat\w*|link\w*|between)\b/i.test(question)) {
      request = { mode: 'Path', from: candidates[0], to: candidates[1], people: false }
    } else if (candidates.length <= 1) {
      const focus = candidates[0]
      const scoped = source.view?.filters?.length || source.view?.summary?.selectedSection
      if (focus || !scoped) {
        retrieval = retrieveGraph(model, question, focus)
        if (retrieval) {
          concept = retrieval.root
          request = undefined
        } else if (named?.some((e) => !e.row)) concept = focus
      }
    }
  }
  if (!request && !concept) return
  const graph = { claims: model.claims, edges: model.edges }
  const result = request && traceGraph(model, request)
  const from = result?.from ?? (concept ? model.entries.get(concept) : undefined)
  const to = result?.to
  if (!from || from.claim || (request?.to && !to))
    return { graph, snapshot: { unavailable: true }, rows: [] as RecordItem[], citations: new Set<string>() }
  const links =
    retrieval?.links ??
    result?.links ??
    new Set(
      model.links
        .filter((link) => link.relation && (link.from === from.id || link.to === from.id))
        .sort(
          (a, b) => Number(!!model.entries.get(a.to)?.source) - Number(!!model.entries.get(b.to)?.source),
        ),
    )
  const label = (id: string) => model.entries.get(id)!.label.slice(0, 92)
  const rows = new Set<RecordItem>()
  const citations = new Set<string>()
  function describe(id: string) {
    const { row, type, group, aliases } = model.entries.get(id)!
    if (aliases) {
      for (const neighbor of model.neighbors.get(id) ?? []) {
        const claim = model.entries.get(neighbor.id)?.claim
        if (claim?.definition?.builtin === 'alsoKnownAs') citations.add(claim.id)
      }
    }
    if (row && row.id !== source.item?.id) rows.add(row)
    return {
      title: label(id),
      type,
      domain: group,
      aliases: aliases?.slice(0, 4),
      href: row ? '#/' + routeFor(row, source.page) : undefined,
    }
  }
  const origin = describe(from.id)
  const destination = to && describe(to.id)
  const path = []
  const steps = new Map<string, number[]>()
  const primary = new Set<string>()
  for (const edge of links) {
    const step = {
      from: describe(edge.from),
      relation: edge.predicate ?? (edge.relation === 'custom' ? edge.labels[0] : edge.relation),
      to: describe(edge.to),
    }
    if (JSON.stringify([...path, step]).length > 2600) break
    path.push(step)
    const proof = retrieval?.preferred.get(edge) ?? edge.evidence[0]
    if (proof) primary.add(proof.id)
    for (const c of edge.evidence) {
      citations.add(c.id)
      steps.set(c.id, [...(steps.get(c.id) ?? []), path.length])
    }
  }
  return {
    graph,
    snapshot: {
      mode: retrieval?.mode ?? request?.mode ?? 'Concept',
      groups: retrieval?.groups,
      origin: retrieval?.mode === 'Overview' ? undefined : origin,
      destination,
      path,
      totalLinks: retrieval?.matched ?? links.size,
      partial: !!retrieval?.partial || path.length < links.size,
    },
    rows: [...rows],
    citations: new Set([...primary, ...citations]),
    steps,
  }
}
