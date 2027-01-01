import { issueLinks, issueOperations, similarCases } from '../domains/workspace/issueInvestigation.ts'
import { asksInvestigation } from './agentIssue.ts'
import { names, type RecordItem } from '../workspace.ts'
import { identifier } from '../editor/identifier.ts'
import { visibleKnowledge, knowledgeMap } from '../domains/workspace/knowledgeMap.ts'
import { operationalEvidence } from '../domains/workspace/operationalEvidence.ts'
import { developmentTrace } from '../domains/workspace/developmentTrace.ts'
import { traceGraph, type Model, type Trace } from '../domains/workspace/knowledgeTrace.ts'
import {
  groupEvidence,
  lifecycleEvidence,
  retrieveGraph,
  type Retrieval,
} from '../domains/workspace/graphRetrieval.ts'
import { incidentEvidence } from './agentIncident.ts'
import { incidentTrace } from '../domains/workspace/incidentTrace.ts'
import { infrastructureGraph } from '../domains/workspace/infrastructureGraph.ts'
import { infrastructureScope } from '../domains/operations/infrastructureScope.ts'
import { allowTraversal } from './agentGraph.ts'
import { scopedRows, type AgentSource } from './agentContext.ts'
import { contributorKinds } from './contributorNavigation.ts'
import { recordGlyphs } from '../design-system/workspaceGlyphs.ts'
import { routeFor } from './navigation.ts'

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
      glyph: recordGlyphs[r.kind],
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

const normalize = (v: string) =>
  ' ' +
  v
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#+.-]+/gu, ' ')
    .replace(/\.+(?= |$)/g, '')
    .trim() +
  ' '
type NameHit = { e: Model['all'][number]; name: string; order: number }
const namesByWord = new WeakMap<Model, Map<string, NameHit[]>>()
function nameIndex(model: Model) {
  const found = namesByWord.get(model)
  if (found) return found
  const index = new Map<string, NameHit[]>()
  for (const [order, e] of model.all.entries()) {
    if (e.claim || e.source) continue
    const resource = model.infrastructure.get(e.id)
    const short =
      resource?.observation?.kind === 'discovery'
        ? resource.name
        : resource?.observation?.kind === 'cloud'
          ? (resource.name.split(' · ').at(-1) ?? '')
          : ''
    for (const label of new Set([e.label, short, ...(e.aliases ?? [])])) {
      if (label.length < 3) continue
      const name = normalize(label)
      const word = name.slice(1, name.indexOf(' ', 1))
      const list = index.get(word)
      if (list) list.push({ e, name, order })
      else index.set(word, [{ e, name, order }])
    }
  }
  namesByWord.set(model, index)
  return index
}

// Match whole names only, ignore overlapping shorter names and leave
// ambiguous references unresolved. Explicit selections always take priority.
function namedEntities(model: Model, question: string) {
  const text = normalize(question)
  const index = nameIndex(model)
  const hits: NameHit[] = []
  for (const word of new Set(text.split(' '))) {
    for (const hit of index.get(word) ?? []) if (text.includes(hit.name)) hits.push(hit)
  }
  // A path starts at the first name in the question, independently of ring order.
  hits.sort((a, b) => text.indexOf(a.name) - text.indexOf(b.name) || a.order - b.order)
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
  const node = source.graphNode
  const graphView = source.page.key === 'knowledge' || source.page.topologyQuery !== undefined
  const viewTrace = graphView && !source.item ? source.view?.trace : undefined
  const roots = source.item ? [source.item, ...selected] : selected
  let request: Trace | undefined =
    viewTrace ??
    (roots.length === 2 && /\b(path|connect\w*|relat\w*|link\w*|between)\b/i.test(question)
      ? { mode: 'Path' as const, from: roots[0].id, to: roots[1].id, people: true }
      : roots.length === 1 && /\b(downstream|blast radius|impact|what depends on)\b/i.test(question)
        ? { mode: 'Impact' as const, from: roots[0].id, people: false }
        : undefined)
  let concept = graphView && !source.item ? source.view?.selectedConceptId : undefined
  // An explicit node wins over name matches, prior traces and inferred question intent.
  if (node) {
    concept = node.id
    request = undefined
  }
  const issue = source.item?.kind === 'issue' && asksInvestigation(question) ? source.item : undefined
  if (issue) {
    concept = issue.id
    request = undefined
  }
  const monitoring = source.role === 'ic' ? undefined : (node?.monitoring ?? source.monitoring)
  const hasClaims = source.claims?.some((c) => c.approved)
  const lookup =
    !source.view?.selectedClaimId &&
    (hasClaims ||
      monitoring ||
      source.development ||
      source.repositories?.length ||
      graphView)
  if (!request && !concept && !lookup) return
  const topology = (node?.page ?? source.page).topologyQuery
  const scope = monitoring && topology !== undefined ? infrastructureScope(monitoring, topology) : undefined
  const live = scope?.filtered ?? monitoring
  const incidentId =
    node?.page.incidentTraceId ??
    (live &&
    !node &&
    !selected.length &&
    !viewTrace &&
    /\b(incident|root cause|downstream|blast radius|clos(?:e|ed|ing|ure)|resolv\w*|recover\w*|runbook|mitigat\w*|investigat\w*|outage|exposed|impact)\b/i.test(
      question,
    )
      ? source.item?.incident
        ? source.item.id
        : !source.item && source.view?.layout === 'Graph' && source.view.summary?.incident
          ? source.page.incidentTraceId
          : undefined
      : undefined)
  if (incidentId && !node && live) {
    concept = incidentId
    request = undefined
  }
  const project = source.projectKnowledge ?? knowledgeMap
  const model = project(
    source.item ? source.items.map((r) => (r.id === source.item?.id ? source.item : r)) : source.items,
    source.claims ?? [],
    live,
    topology !== undefined ? 'infrastructure' : 'workspace',
    source.development,
    topology === undefined ? source.repositories : undefined,
  )
  if (issue && !model.entries.get(issue.id)?.row)
    throw Error('This issue is unavailable for Knowledge Graph investigation.')
  const graph = { claims: model.claims, edges: model.edges }
  const unavailable = () => ({
    graph,
    snapshot: { unavailable: true, origin: undefined, partial: undefined },
    rows: [] as RecordItem[],
    citations: new Set<string>(),
    steps: undefined,
  })
  let retrieval: Retrieval | undefined
  let operational = false
  let focusedPath: ReturnType<typeof developmentTrace>
  if (
    !issue &&
    !node &&
    !incidentId &&
    !viewTrace &&
    lookup &&
    (!request || (request.mode === 'Impact' && model.claims.some((c) => c.pattern)))
  ) {
    const matches = concept ? [] : namedEntities(model, question)
    // Never substitute the environment or a similarly numbered change for
    // a missing requirement or pull request in a deployment question.
    const releaseQuestion = /\b(ship\w*|deploy\w*|release\w*|reach\w*|production)\b/i.test(question)
    if (!concept && !roots.length && releaseQuestion) {
      const references = question.match(/\b(?:REQ-\d+|[\w-]+\/[\w.-]+#\d+)\b/gi) ?? []
      if (
        references.some(
          (ref) =>
            !matches?.some((e) =>
              [e.label, ...(e.aliases ?? [])].some((label) => label.toLowerCase() === ref.toLowerCase()),
            ),
        )
      )
        return unavailable()
    }
    // A follow-up clause may ask to connect evidence or compare publishers.
    // Only infer a path from the main question unless a path is requested explicitly.
    const mainQuestion = question.split(/[?!]|\.\s/u, 1)[0]
    const pathIntent = /\bpath\b/i.test(question) || /\b(connect\w*|between)\b/i.test(mainQuestion)
    // "Did REQ-42 ship to Production?" names an environment as context, not a second change.
    const named =
      matches?.some((e) => e.type !== 'environment') && releaseQuestion && !pathIntent
        ? matches.filter((e) => e.type !== 'environment')
        : matches
    if (!named && !roots.length) return
    const candidates = concept
      ? [concept]
      : [...new Set([...roots.map((r) => r.id), ...(named ?? []).map((e) => e.id)])]
    // Explicit paths win. Asking for several relationships (for example, both
    // maintainers) needs each subject's evidence, not a shortest path between them.
    if (!request && !pathIntent) retrieval = operationalEvidence(model, question, candidates)
    if (retrieval) {
      operational = true
      concept = retrieval.root
    } else if (candidates.length === 2 && /\b(path|connect\w*|relat\w*|link\w*|between)\b/i.test(question)) {
      request = { mode: 'Path', from: candidates[0], to: candidates[1], people: false }
    } else if (candidates.length <= 1) {
      const focus = candidates[0]
      const scoped = source.view?.filters?.length || source.view?.summary?.selectedSection
      if (focus || !scoped) {
        const root = focus ? model.entries.get(focus) : undefined
        if (root && !root.row) focusedPath = developmentTrace(model, root, question)
        retrieval = focusedPath
          ? lifecycleEvidence(model, question, focus, focusedPath)
          : retrieveGraph(model, question, focus)
        if (retrieval) {
          concept = retrieval.root
          request = undefined
        } else if (named?.some((e) => !e.row)) concept = focus
      }
    }
  }
  if (!request && !concept) return
  const result = request && traceGraph(model, request)
  const groupScope =
    node?.group && scope
      ? infrastructureGraph(
          model,
          scope.filtered,
          !!(scope.key || scope.environment),
          node.example && !scope.all.length,
          node.now,
        ).ids
      : undefined
  const selection = node?.group && groupEvidence(model, node.group, groupScope)
  const from = selection?.members[0] ?? result?.from ?? (concept ? model.entries.get(concept) : undefined)
  const to = result?.to
  if (node && !from)
    throw Error('This node is no longer available. Choose a node on the graph and try again.')
  if (!from || (from.claim && !node) || (request?.to && !to)) return unavailable()
  const incidentNow = node?.now ?? source.observationTime
  const target = incidentId && model.entries.get(incidentId)?.row?.incident
  const inScope =
    target &&
    (live?.scopes ?? (live ? [live] : [])).some(
      (s) =>
        s.status === 'ready' &&
        s.environment === target.environment &&
        s.services.some((service) => service.id === target.serviceId),
    )
  const incident =
    !selection && incidentId && live && inScope && incidentNow !== undefined
      ? incidentTrace(model, source.items, live, incidentId, incidentNow)
      : undefined
  if (incidentId && !node && !incident) return unavailable()
  const investigation = incident?.ids.has(from.id) ? incident : undefined
  const lifecycle =
    issue || selection || result || investigation || operational
      ? undefined
      : (focusedPath ?? developmentTrace(model, from, question))
  if (node && !selection && !investigation && !lifecycle && model.infrastructure.has(from.id))
    retrieval = operationalEvidence(model, question, [from.id]) ?? retrieveGraph(model, question, from.id)
  const links =
    (issue && issueLinks(model, issue)) ??
    selection?.links ??
    lifecycle ??
    retrieval?.links ??
    result?.links ??
    (investigation && !node
      ? investigation.links
      : new Set([
          ...(investigation?.links ?? []),
          ...model.links
            .filter((link) => (link.relation || from.claim) && (link.from === from.id || link.to === from.id))
            .sort(
              (a, b) => Number(!!model.entries.get(a.to)?.source) - Number(!!model.entries.get(b.to)?.source),
            ),
        ]))
  const label = (id: string) => model.entries.get(id)!.label.slice(0, 92)
  const rows = new Set<RecordItem>()
  const citations = new Set<string>()
  if (!selection && from.claim) citations.add(from.claim.id)
  function describe(id: string) {
    const { row, type, group, aliases, claim, factoryHref } = model.entries.get(id)!
    if (selection && claim) citations.add(claim.id)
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
      href: row ? '#/' + routeFor(row, source.page) : factoryHref,
    }
  }
  const origin =
    selection && node?.group
      ? {
          title: (node.group.branch ?? node.group.domain).slice(0, 92),
          domain: node.group.domain,
          type: node.group.branch ? 'branch' : 'domain',
          aliases: undefined,
          memberCount: selection.members.length,
          members: selection.sample.map((e) => label(e.id)),
        }
      : { ...describe(from.id), ...(from.factorySummary && { factorySummary: from.factorySummary }) }
  const destination = to && describe(to.id)
  const path = []
  const steps = new Map<string, number[]>()
  const primary = new Set<string>()
  for (const edge of links) {
    const step = {
      from: describe(edge.from),
      source:
        edge.observation?.source ??
        (model.entries.get(edge.from)?.factoryHref || model.entries.get(edge.to)?.factoryHref
          ? 'Software Factory'
          : edge.structured
            ? source.development?.examples
              ? 'Example'
              : 'GitHub Flow and Span records'
            : undefined),
      relation:
        edge.predicate ?? (edge.relation === 'custom' || !edge.relation ? edge.labels[0] : edge.relation),
      to: describe(edge.to),
    }
    if (JSON.stringify([...path, step]).length > (issue ? 3200 : lifecycle ? 4800 : 2600)) break
    path.push(step)
    const proof = retrieval?.preferred.get(edge) ?? edge.evidence[0]
    if (proof) primary.add(proof.id)
    for (const c of edge.evidence) {
      citations.add(c.id)
      steps.set(c.id, [...(steps.get(c.id) ?? []), path.length])
    }
  }
  const now = source.observationTime ?? source.development?.now ?? live?.evaluatedAt
  const cases = issue && now !== undefined ? similarCases(model, issue, now) : []
  const report =
    issue && now !== undefined
      ? issueOperations(model, [...links].slice(0, path.length), selected, source.items, live, now)
      : undefined
  const issueInvestigation = issue && {
    operations: report?.operations ?? [],
    similarTitlesOnly: cases.map((r) => ({
      title: r.title.slice(0, 80),
      href: '#/' + routeFor(r, source.page),
    })),
  }
  return {
    graph,
    snapshot: {
      issueInvestigation,
      mode: issue
        ? 'Issue investigation'
        : (retrieval?.mode ?? request?.mode ?? (node ? 'Related' : 'Concept')),
      example: source.example || node?.example || !!source.development?.examples || undefined,
      incident: investigation && incidentEvidence(investigation, model, from.id),
      groups: retrieval?.groups,
      origin: retrieval?.mode === 'Overview' ? undefined : origin,
      destination,
      path,
      totalLinks: selection?.total ?? retrieval?.matched ?? links.size,
      partial:
        !!report?.partial ||
        (selection
          ? selection.members.length > selection.sample.length || selection.total > links.size
          : lifecycle
            ? links.size >= 24
            : !!retrieval?.partial) ||
        path.length < links.size,
    },
    rows: [...new Set([...rows, ...cases])],
    citations: new Set([...primary, ...citations]),
    steps,
  }
}
