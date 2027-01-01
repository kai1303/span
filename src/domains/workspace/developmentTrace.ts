import type { Connection, Entry } from './knowledgeMap.ts'
import type { Model } from './knowledgeTrace.ts'

const domains = new Set(['Product', 'Code', 'QA', 'CI/CD'])
const endpoints = new Set([
  'person',
  'team',
  'repository',
  'environment',
  'branch',
  'pipeline',
  'service',
  'project',
  'document',
  'component',
  'api',
  'test suite',
  'test case',
  'feature flag',
])
const development = (e: Entry) =>
  !!e.factoryHref || (domains.has(e.group) && !e.row && e.type !== 'repository' && !e.claim)
const business = new Set(['ownedBy', 'responsibleFor', 'maintains', 'supports'])

// An immutable link array is shared across metadata-only edits. Reuse its
// traversal index without extending the lifetime of an obsolete projection.
const indexes = new WeakMap<Connection[], Map<string, Connection[]>>()
function lifecycleIndex(model: Model) {
  const cached = indexes.get(model.links)
  if (cached) return cached
  const index = new Map<string, Connection[]>()
  for (const edge of model.links) {
    if (!edge.relation) continue
    const a = model.entries.get(edge.from)!
    const b = model.entries.get(edge.to)!
    if (a.source || b.source || a.claim || b.claim) continue
    const relation = edge.predicate ?? edge.relation
    if (business.has(relation)) {
      // Only follow a product or service to its owners and goals, never the reverse.
      const subject = relation === 'maintains' || relation === 'responsibleFor' ? b : a
      if (subject.row?.kind !== 'project' && subject.row?.kind !== 'service') continue
      const id = subject.id
      if (!index.has(id)) index.set(id, [])
      index.get(id)!.push(edge)
      continue
    }
    if (
      !development(a) &&
      !development(b) &&
      edge.predicate !== 'targetsEnvironment' &&
      !['deployedTo', 'causedBy'].includes(edge.relation)
    )
      continue
    for (const id of [edge.from, edge.to]) {
      const list = index.get(id) ?? []
      list.push(edge)
      index.set(id, list)
    }
  }
  indexes.set(model.links, index)
  return index
}

const limit = 24
const stages: [RegExp, string[]][] = [
  // Reserve narrow requests before broad delivery and QA stages fill the byte budget.
  [/\b(flags?|gates?|gated|rollouts?|enabled)\b/i, ['controlsFeature']],
  [/\b(author\w*|wrote)\b/i, ['authored']],
  [/\b(review\w*|approv\w*)\b/i, ['reviews', 'approvesPull']],
  [/\b(defects?|regressions?|bugs?)\b/i, ['foundDefect', 'resolvesDefect']],
  [
    /\b(ship\w*|deploy\w*|production|releases?|services?|environments?)\b/i,
    ['deployedTo', 'targetsEnvironment', 'rollsOut', 'includesFeature'],
  ],
  [/\b(prs?|pull requests?|commits?|code)\b/i, ['implements', 'mergedAs', 'addressesTask']],
  [
    /\b(qa|test\w*|verif\w*|pass\w*|fail\w*)\b/i,
    ['testsBuild', 'failedTest', 'passedTest', 'verifies', 'foundDefect'],
  ],
  [
    /\b(builds?|artifacts?|pipelines?)\b/i,
    ['builtFrom', 'producesArtifact', 'packagesArtifact', 'triggersBuild'],
  ],
  [/\b(features?|requirements?|criteri\w*|projects?)\b/i, ['specifies', 'satisfies', 'hasCriterion']],
  [/\b(owners?|owns?|who|teams?|responsible|maintain\w*)\b/i, ['ownedBy', 'maintains', 'responsibleFor']],
  [/\b(objectives?|goals?)\b/i, ['supports']],
  [/\bwho\b/i, ['authored', 'reviews', 'approvesPull']],
]
const delivery = [
  'implements',
  'mergedAs',
  'builtFrom',
  'producesArtifact',
  'packagesArtifact',
  'rollsOut',
  'deployedTo',
  'targetsEnvironment',
  'testsBuild',
  'failedTest',
  'passedTest',
  'verifies',
]

// A lifecycle trace can span more than three hops. Shared repositories, people, test definitions
// and environments are context, never bridges to another change.
export function developmentTrace(model: Model, root: Entry, question: string) {
  if (root.claim || root.source || !model.all.some(development)) return
  if (
    !development(root) &&
    !/\b(lifecycle|production|deploy\w*|ship\w*|releases?|builds?|tests?|pull requests?|prs?|requirements?|commits?)\b/i.test(
      question,
    )
  )
    return
  const index = lifecycleIndex(model)
  // Discover shortest paths before spending the context budget. A busy pull
  // request can have more reviews than the entire trace has room for.
  const paths = new Map<string, Connection[]>([[root.id, []]])
  const requested = stages.flatMap(([pattern, relations]) => (pattern.test(question) ? relations : []))
  const priority = new Set([...requested, ...delivery])
  const first = new Map<string, Map<string, Connection[]>>()
  const nearby = new Set<Connection>()
  for (const [id, path] of paths) {
    const here = model.entries.get(id)!
    const terminal =
      id !== root.id && (endpoints.has(here.row?.kind ?? here.type) || (!!root.factoryHref && !!here.row))
    for (const edge of index.get(id) ?? []) {
      const relation = edge.predicate ?? edge.relation!
      const leaf = business.has(relation)
      if (leaf ? !priority.has(relation) : terminal) continue
      const next = edge.from === id ? edge.to : edge.from
      if (nearby.size < limit) nearby.add(edge)
      if (priority.has(relation)) {
        const examples = first.get(relation) ?? new Map<string, Connection[]>()
        // A deployment can roll out both a release and a commit. Keep both proofs.
        const target = model.entries.get(edge.to)!.type
        if (!examples.has(target)) examples.set(target, [...path, edge])
        first.set(relation, examples)
      }
      if (!leaf && path.length + 1 < limit && !paths.has(next)) paths.set(next, [...path, edge])
    }
  }
  if (![...paths.keys()].some((id) => development(model.entries.get(id)!))) return
  // Emit bridges before their endpoints so even a byte-truncated prefix stays connected.
  const links = new Set<Connection>()
  for (const relation of priority) {
    for (const path of first.get(relation)?.values() ?? []) {
      for (const edge of path) if (links.size < limit) links.add(edge)
    }
  }
  for (const edge of nearby) if (links.size < limit) links.add(edge)
  return links
}
