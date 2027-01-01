import { discoverInfrastructure } from './infrastructureDiscovery.ts'
import { repositoryName } from './github.ts'
import { factoryOutcomes, repairSummary } from './factoryOutcomes.ts'
import {
  compareLessons,
  lessonId,
  lessonKey,
  lessonResult,
  lessonSummary,
  rollbackComparison,
  rollbackReason,
  type FactoryLesson,
  type LessonComparison,
  type LessonUse,
} from '../factory/lesson.ts'
import { factoryGraph, type FactorySession } from './factoryGraph.ts'
import { developmentGraph, type Development } from './developmentGraph.ts'
import type { Observation, Topology } from '../operations/infrastructure.ts'
import { runbooks } from '../operations/runbooks.ts'
import { names, type RecordItem } from '../../workspace.ts'
import { reportable } from '../insights/privacy.ts'
import { claimRelation, knowledgeNames as sources, type Claim } from './knowledge.ts'
import { knowledgeGraph, type Relation } from './knowledgeGraph.ts'
import { graphDomains, graphTypes, graphTypeName, graphSignature, signatures } from './graphSchema.ts'
import { isContributor } from './identity.ts'
import { communicationSource } from './communication.ts'
import { usableClaims } from './reviewedKnowledge.ts'

export type Domain = 'Delivery' | 'Strategy' | (typeof graphDomains)[number]
export const domains: Domain[] = isContributor
  ? ['Delivery', 'Operations', 'Strategy', ...graphDomains]
  : [
      'Strategy',
      'Product',
      'Delivery',
      'Architecture',
      'Code',
      'QA',
      'CI/CD',
      'Infrastructure',
      'Operations',
      'People',
      'Communication',
      'Knowledge',
    ]
export type Entry = {
  id: string
  label: string
  group: Domain
  branch: string
  type: string
  privateKind?: RecordItem['kind']
  row?: RecordItem
  aliases?: string[]
  source?: boolean
  claim?: Claim
  factoryHref?: string
  factorySummary?: string
  lesson?: {
    decision?: FactoryLesson['decision']
    rollbackEvidence?: Set<string>
    comparisons: Map<string, LessonComparison>
    creator: string
    consumers: Map<string, (LessonUse & { href?: string })[]>
  }
  checkout?: boolean
}
export type Connection = {
  from: string
  to: string
  predicate?: string
  observation?: Observation
  structured?: boolean
  relation?: Relation
  labels: [string, string]
  evidence: Claim[]
}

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

// Require a sector and a branch whenever a new workspace kind is introduced.
const placement: Record<RecordItem['kind'], [Domain, string]> = {
  project: ['Delivery', 'Projects'],
  issue: ['Delivery', 'Tasks'],
  document: ['Delivery', 'Documents'],
  link: ['Delivery', 'Links'],
  person: ['People', 'Team'],
  position: ['People', 'Positions'],
  candidate: ['People', 'Candidates'],
  meeting: [isContributor ? 'People' : 'Communication', 'Meetings'],
  growth: ['People', 'Growth notes'],
  delegation: ['People', 'Delegations'],
  risk: ['Delivery', 'Risks'],
  stakeholder: ['People', 'Partners'],
  decision: ['Delivery', 'Decisions'],
  commitment: ['Delivery', 'Commitments'],
  objective: ['Strategy', 'Objectives'],
  strategy: ['Strategy', 'Initiatives'],
  budget: ['Strategy', 'Budget'],
  metric: ['Strategy', 'Metrics'],
  pulse: ['People', 'Team check-ins'],
  report: ['Knowledge', 'Reports'],
  service: [isContributor ? 'Operations' : 'Architecture', 'Services'],
  deployment: [isContributor ? 'Operations' : 'CI/CD', 'Deployments'],
  incident: ['Operations', 'Incidents'],
}
export function recordDomain(kind: RecordItem['kind']) {
  return placement[kind][0]
}
export const branches = Object.fromEntries(
  Object.entries(placement).map(([kind, [, branch]]) => [kind, branch]),
)

export function conceptId(type: string, label: string) {
  return 'concept:' + JSON.stringify([type, label.trim().replace(/\s+/g, ' ').toLowerCase()])
}

export type RepositoryNode = {
  id: string
  name: string
  github: string | null
  sessions: FactorySession[]
  lessons?: FactoryLesson[]
}

export function checkoutNodeId(repo: Pick<RepositoryNode, 'github' | 'id'>) {
  return repo.github
    ? conceptId('repository', repo.github)
    : 'source:' + JSON.stringify(['repository', 'checkout:' + repo.id])
}

export function knowledgeMap(
  items: RecordItem[],
  raw: Claim[],
  monitoring?: Topology,
  view: 'workspace' | 'infrastructure' = 'workspace',
  development?: Development,
  repositories?: RepositoryNode[],
) {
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
    entries.set(row.id, recordEntry(row, graph.records))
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
  const recordLinkCount = links.length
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
        branch: type === 'team' ? 'Teams' : graphTypeName(type),
        source: !!sourceKey && group === 'Communication',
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
  if (development) {
    const vocabulary = new Map(signatures.map((s) => [s.id, s.verb]))
    const known = new Set(
      [...entries.values()]
        .filter((e) => !e.row && e.type === 'pull request')
        .map((e) => e.label.toLowerCase()),
    )
    developmentGraph(
      visible,
      development,
      known,
      (type, label) => entity(type, label, 'Architecture')!,
      (from, predicate, to) => {
        const verb = vocabulary.get(predicate)
        if (!verb || !entries.has(from) || !entries.has(to) || from === to) return
        const existing = assertions.get(key(from, to, 'custom', verb))
        const edge = existing ?? connect(from, to, [verb, '← ' + verb], 'custom')
        edge.predicate = predicate
        edge.structured = true
      },
    )
  }
  // A GitHub slug shares the PR graph's canonical repository. Folder names alone never bind services.
  const outcomes = factoryOutcomes(visible, development)
  const histories = new Map<string, FactorySession[]>()
  const connected = new Set<string>()
  for (const repo of repositories ?? []) {
    const duplicate =
      !repo.github &&
      repositories?.some((other) => other.id !== repo.id && !other.github && other.name === repo.name)
    const id = entity(
      'repository',
      repo.github ?? (duplicate ? repo.name + ' · ' + repo.id.slice(-6) : repo.name),
      'Code',
      repo.github ? undefined : 'checkout:' + repo.id,
    )!
    entries.get(id)!.checkout = true
    if (repo.github && !connected.has(id)) {
      connected.add(id)
      for (const row of visible) {
        if (
          row.kind === 'service' &&
          repositoryName(row.service?.repository ?? '').toLowerCase() === repo.github
        )
          connect(row.id, id, ['Uses repository', 'Service'], 'custom').structured = true
      }
    }
    for (const run of repo.sessions) {
      const task = entries.get(run.task)?.row
      if (task?.kind !== 'issue' || run.stage === 'discarded') continue
      const history = histories.get(id) ?? []
      history.push(run)
      histories.set(id, history)
      factoryGraph(
        run,
        task.title,
        id,
        (type, label, group, key, href, summary) => {
          const node = entity(type, label, group, key)!
          const entry = entries.get(node)!
          if (href) entry.factoryHref = href
          if (summary) entry.factorySummary = summary
          return node
        },
        (from, to, labels) => {
          connect(from, to, labels, 'custom').structured = true
        },
        outcomes(run, repo.github),
      )
    }
  }
  const decisions: { lesson: FactoryLesson; repository: string; entry: Entry }[] = []
  const lessonRepos = new Map<string, string>()
  // A lesson outlives its full transcript. Link back only when the original
  // approved run still belongs to this ticket, commit and repository.
  for (const repo of repositories ?? []) {
    const repository = checkoutNodeId(repo)
    for (const lesson of repo.lessons ?? []) {
      const task = entries.get(lesson.ticket)?.row
      if (task?.kind !== 'issue' || task.status === 'Canceled') continue
      const key = lessonKey(lesson.session)
      const id = entity('factory lesson', 'Lesson · ' + task.title, 'Code', key)!
      const entry = entries.get(id)!
      if (entry.factorySummary) continue
      lessonRepos.set(lesson.session, repository)
      if (lesson.decision || lesson.rollbacks?.length) decisions.push({ lesson, repository, entry })
      entry.factorySummary = lessonSummary({ ...lesson, decision: undefined, rollbacks: undefined })
      const consumers: NonNullable<Entry['lesson']>['consumers'] = new Map()
      entry.lesson = { creator: task.id, consumers, comparisons: new Map() }
      connect(id, task.id, ['Created by task', 'Created lesson'], 'custom').structured = true
      for (const use of lesson.uses ?? []) {
        const other = entries.get(use.ticket)?.row
        if (
          other?.kind !== 'issue' ||
          other.status === 'Canceled' ||
          other.id === task.id ||
          !use.reports.length
        )
          continue
        const retained = histories.get(repository)?.find((r) => r.id === use.session)
        if (retained && (retained.task !== other.id || retained.stage === 'cancelled')) continue
        if (!consumers.has(other.id)) consumers.set(other.id, [])
        const { role, attempt } = use.reports[0]
        const href =
          retained &&
          `#/factory?run=${encodeURIComponent(use.session)}&view=knowledge&stage=${role}&attempt=${attempt}`
        consumers.get(other.id)!.push({ ...use, href })
      }
      for (const [ticket, uses] of consumers) {
        const result = lessonResult(uses)
        const labels: [string, string] =
          result === 'helped'
            ? ['Helped task', 'Helpful lesson']
            : result === 'didNotHelp'
              ? ['Didn’t help task', 'Unhelpful lesson']
              : ['Used by task', 'Used lesson']
        connect(id, ticket, labels, 'custom').structured = true
      }
      connect(id, repository, ['Applies to repository', 'Factory lesson'], 'custom').structured = true
      const run = histories
        .get(repository)
        ?.find(
          (r) =>
            r.id === lesson.session &&
            r.stage === 'approved' &&
            r.task === lesson.ticket &&
            r.commit === lesson.commit,
        )
      if (!run) continue
      entry.factoryHref = '#/factory?run=' + encodeURIComponent(run.id) + '&view=knowledge'
      for (const [type, prefix, label] of [
        ['factory session', 'session:', 'Learned from session'],
        ['commit', 'factory-commit:', 'Recorded at commit'],
        ['test run', 'checks:', 'Check evidence'],
      ] as const) {
        const target = 'source:' + JSON.stringify([type, prefix + run.id])
        if (entries.has(target)) connect(id, target, [label, 'Factory lesson'], 'custom').structured = true
      }
    }
  }
  // The repository feed and workspace snapshot may refresh separately.
  // Hide a decision as soon as either supporting task leaves this view.
  for (const { lesson, repository, entry } of decisions) {
    const decision = lesson.decision
    if (!decision) continue
    const consumers = entry.lesson!.consumers
    const evidence = [...consumers.values()].filter((uses) => {
      const latest = uses.find((u) => u.outcome?.stage === 'approved')
      return latest && decision.sessions.includes(latest.session) && lessonResult(uses) === 'didNotHelp'
    })
    if (evidence.length !== 2) continue
    if (decision.replacement) {
      const target = lessonId(decision.replacement)
      const successor = entries.get(target)
      if (
        decision.replacement !== decision.sessions[0] ||
        lessonRepos.get(decision.replacement) !== repository ||
        !successor?.lesson ||
        !consumers.get(successor.lesson.creator)?.some((u) => u.session === decision.replacement)
      )
        continue
      // Compare only validated, visible pairs. A middle version can have
      // both an earlier and a later neighbor with distinct results.
      const comparison = compareLessons(consumers, successor.lesson.consumers)
      entry.lesson!.comparisons.set(target, comparison)
      successor.lesson.comparisons.set(entry.id, comparison)
      connect(entry.id, target, ['Replaced by', 'Corrects lesson'], 'custom').structured = true
    }
    entry.lesson!.decision = decision
    entry.label =
      (decision.replacement ? 'Replaced lesson · ' : 'Retired lesson · ') + entries.get(lesson.ticket)!.label
    entry.factorySummary = lessonSummary(lesson)
  }
  // A rollback is a historical relationship. New evidence can withdraw a
  // restored lesson again without erasing its earlier trial.
  for (const { lesson, repository, entry } of decisions) {
    for (const rollback of lesson.rollbacks ?? []) {
      if (rollback.original !== lesson.session || lessonRepos.get(rollback.replacement) !== repository)
        continue
      const failed = entries.get(lessonId(rollback.replacement))
      if (
        !failed?.lesson ||
        !entry.lesson?.consumers.get(failed.lesson.creator)?.some((u) => u.session === rollback.replacement)
      )
        continue
      const comparison = rollbackComparison(rollback, entry.lesson.consumers, failed.lesson.consumers)
      if (!comparison) continue
      entry.lesson.comparisons.set(failed.id, comparison)
      failed.lesson.comparisons.set(entry.id, comparison)
      connect(entry.id, failed.id, ['Rolled back replacement', 'Restored original'], 'custom').structured =
        true
      for (const [node, version, sample, label] of [
        [entry, rollback.original, rollback.before, 'Restored lesson'],
        [failed, rollback.replacement, rollback.after, 'Rolled-back lesson'],
      ] as const) {
        const detail = node.lesson!
        detail.rollbackEvidence ??= new Set()
        for (const session of sample.sessions) detail.rollbackEvidence.add(session)
        if (detail.decision) continue
        node.label = label + ' · ' + entries.get(detail.creator)!.label
        node.factorySummary = rollbackReason(rollback, version) + '\n' + node.factorySummary
      }
    }
  }
  for (const [id, sessions] of histories) {
    const summary = repairSummary(sessions)
    if (summary) entries.get(id)!.factorySummary = summary
  }
  // Infrastructure observations are disposable. Never turn them into approved text claims.
  function operationalLink(from: string, to: string, predicate: string, verb: string) {
    const link = connect(from, to, [verb, '← ' + verb], 'custom')
    link.predicate = predicate
    return link
  }
  const recoveryEnvironments = new Map<string, string>()
  for (const book of runbooks(items)) {
    if (!entries.has(book.id) || !entries.has(book.service)) continue
    const id = entity(
      'runbook',
      book.title + ' · ' + book.environment,
      'Infrastructure',
      'runbook:' + book.id,
    )!
    recoveryEnvironments.set(id, book.environment)
    operationalLink(book.id, id, 'documentsRunbook', 'documents runbook')
    operationalLink(id, book.service, 'guidesRecovery', 'guides recovery of')
  }
  // Only production dependencies are projected into the global impact graph.
  const infrastructure: GraphData['infrastructure'] = new Map()
  for (const live of monitoring?.scopes ?? (monitoring ? [monitoring] : [])) {
    if (live.status !== 'ready' || (view === 'workspace' && live.environment !== 'Production')) continue
    const qualified = [live.context, live.namespace].filter(Boolean).join(' / ')
    const resource = (kind: string, name: string, observation?: Observation) => {
      const cluster = kind === 'cluster'
      const id = entity(
        kind,
        cluster ? name : (kind === 'alert' ? (observation?.text ?? name) : name) + ' · ' + qualified,
        'Infrastructure',
        JSON.stringify(cluster ? [live.context, kind] : [live.context, live.namespace, kind, name]),
      )!
      infrastructure.set(id, {
        cluster: live.context ?? '',
        namespace: cluster ? undefined : live.namespace,
        environment: cluster ? undefined : live.environment,
        observation,
        name:
          kind === 'namespace'
            ? (live.namespace ?? name)
            : kind === 'alert'
              ? (observation?.text ?? name)
              : name,
      })
      return id
    }
    for (const { id } of live.services)
      if (entries.get(id)?.row?.service)
        infrastructure.set(id, {
          cluster: live.context ?? '',
          namespace: live.namespace,
          environment: live.environment,
          name: entries.get(id)!.label,
        })
    const namespace = resource('namespace', live.environment!)
    if (live.context)
      operationalLink(resource('cluster', live.context), namespace, 'hostsNamespace', 'hosts namespace')
    const workloads = new Map<string, string>()
    for (const row of live.observations) {
      if (!entries.get(row.service)?.row?.service || row.kind !== 'workload' || !row.name) continue
      const workload = resource('workload', row.name, row)
      workloads.set(row.service, workload)
      operationalLink(namespace, workload, 'hostsWorkload', 'hosts workload').observation = row
      operationalLink(workload, row.service, 'serves', 'serves').observation = row
    }
    for (const row of live.observations) {
      if (!entries.get(row.service)?.row?.service) continue
      if (
        row.kind === 'dependsOn' &&
        row.to &&
        entries.get(row.to)?.row?.service &&
        !assertions.has(key(row.service, row.to, 'dependsOn'))
      ) {
        connect(
          row.service,
          row.to,
          ['Depends on · ' + row.source, 'Required by · ' + row.source],
          'dependsOn',
        ).observation = row
      }
      if (row.kind === 'route' && row.name)
        operationalLink(
          resource('route', row.source + ' · ' + row.name, row),
          row.service,
          'routesTo',
          'routes to',
        ).observation = row
      if (row.kind === 'cloud' && row.name)
        operationalLink(
          row.service,
          resource('cloud resource', row.source + ' · ' + row.name, row),
          'usesCloudResource',
          'uses cloud resource',
        ).observation = row
      if (row.kind === 'alert')
        operationalLink(
          resource('alert', row.source + ' · ' + row.text + ' · ' + row.service, row),
          row.service,
          'warnsAbout',
          'warns about',
        ).observation = row
      const workload = workloads.get(row.service)
      if (row.kind === 'application' && row.name && workload)
        operationalLink(
          resource('application', row.name, row),
          workload,
          'reconciles',
          'reconciles',
        ).observation = row
    }
    if (!isContributor) discoverInfrastructure(live, entries, workloads, namespace, resource, operationalLink)
  }
  return finishMap({
    infrastructure,
    recoveryEnvironments,
    entries,
    links,
    neighbors,
    edges: graph.edges,
    claims,
    recordLinkCount,
  })
}

export function recordEntry(row: RecordItem, records: Map<string, RecordItem>): Entry {
  const parent =
    row.deployment?.serviceId ||
    row.incident?.serviceId ||
    (recordDomain(row.kind) === 'Delivery' && row.projectId)
  const branch = (parent && records.get(parent)?.title) || branches[row.kind] || names[row.kind]
  return {
    id: row.id,
    label: row.title || 'Untitled ' + names[row.kind],
    type: names[row.kind],
    group: recordDomain(row.kind),
    branch,
    row,
  }
}

type GraphData = {
  infrastructure: Map<
    string,
    { cluster: string; name: string; namespace?: string; environment?: string; observation?: Observation }
  >
  recoveryEnvironments: Map<string, string>
  entries: Map<string, Entry>
  links: Connection[]
  neighbors: Map<string, { label: string; id: string }[]>
  edges: ReturnType<typeof knowledgeGraph>['edges']
  claims: Claim[]
  recordLinkCount: number
}

export function finishMap(
  data: GraphData,
  previous?: { index?: Map<string, string>; dirty: Set<string>; sorted?: Entry[] },
) {
  const { entries, links, neighbors, infrastructure } = data
  const all =
    previous?.sorted ??
    [...entries.values()].sort(
      (a, b) =>
        domains.indexOf(a.group) - domains.indexOf(b.group) ||
        a.branch.localeCompare(b.branch) ||
        a.label.localeCompare(b.label),
    )
  // Agent and Home traces do not use the Explorer text index.
  let searchIndex: Map<string, string> | undefined
  function buildSearchIndex() {
    // Build searchable text once. Include approved vocabulary and both directions of each link.
    const clean = previous?.index
    const dirty = previous?.dirty
    const changed = clean && dirty ? [...dirty].flatMap((id) => entries.get(id) ?? []) : all
    const terms = new Map(
      changed.map((e) => [
        e.id,
        [
          e.label,
          infrastructure.get(e.id)?.cluster,
          infrastructure.get(e.id)?.namespace,
          infrastructure.get(e.id)?.environment,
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
      if (!link.evidence.length) continue
      const aliases = link.evidence.flatMap((c) => c.definition?.aliases ?? [])
      if (aliases.length) for (const id of [link.from, link.to]) terms.get(id)?.push(...aliases)
    }
    const result = new Map(clean)
    if (dirty) for (const id of dirty) if (!entries.has(id)) result.delete(id)
    for (const [id, words] of terms) result.set(id, words.join(' ').toLowerCase())
    return result
  }
  return {
    ...data,
    all,
    cachedSearch: () => searchIndex,
    get searchIndex() {
      return (searchIndex ??= buildSearchIndex())
    },
  }
}

// Keep source citations available in details without duplicating their
// messages and concepts on the ring. Every entity remains addressable.
export function visibleGraph(model: ReturnType<typeof knowledgeMap>) {
  const citation = (e: Entry) => e.claim && (e.group === 'Communication' || e.group === 'Knowledge')
  if (!model.all.some(citation)) return model
  const all = model.all.filter((e) => !citation(e))
  const entries = new Map(all.map((e) => [e.id, e]))
  const neighbors = new Map<string, { label: string; id: string }[]>()
  for (const e of all) {
    const adjacent = model.neighbors.get(e.id)!
    neighbors.set(
      e.id,
      adjacent.every((n) => entries.has(n.id)) ? adjacent : adjacent.filter((n) => entries.has(n.id)),
    )
  }
  const links = model.links.filter((l) => entries.has(l.from) && entries.has(l.to))
  return finishMap(
    {
      entries,
      links,
      neighbors,
      claims: model.claims,
      recordLinkCount: model.recordLinkCount,
      edges: model.edges,
      infrastructure: model.infrastructure,
      recoveryEnvironments: model.recoveryEnvironments,
    },
    { sorted: all, dirty: new Set() },
  )
}

type WindowModel = ReturnType<typeof knowledgeMap>

function rankMatches(model: WindowModel, matches: Entry[]) {
  // Insertion order inside a degree bucket is the tie breaker.
  const buckets = new Map<number, Entry[]>()
  const domains = new Set<Domain>()
  const allowed = matches.length === model.all.length ? model.entries : new Set<string>()
  for (const e of matches) {
    domains.add(e.group)
    if (allowed instanceof Set) allowed.add(e.id)
    const degree = model.neighbors.get(e.id)!.length
    const bucket = buckets.get(degree)
    if (bucket) bucket.push(e)
    else buckets.set(degree, [e])
  }
  const ranked: Entry[] = []
  for (const degree of [...buckets.keys()].sort((a, b) => b - a)) {
    for (const e of buckets.get(degree)!) ranked.push(e)
  }
  return { matches, ranked, allowed, domainCount: domains.size }
}

// Keep the full ranking and the most recent search per immutable, visible snapshot.
// Selection, priority and incident limits are applied afresh, never cached as results.
type WindowIndex = {
  order: Map<string, number>
  outgoing: Map<string, number[]>
  full?: ReturnType<typeof rankMatches>
  search?: ReturnType<typeof rankMatches>
}
const windowIndexes = new WeakMap<WindowModel, WindowIndex>()

function windowIndex(model: WindowModel) {
  let index = windowIndexes.get(model)
  if (!index) {
    const order = new Map<string, number>()
    const outgoing = new Map<string, number[]>()
    model.all.forEach((e, i) => order.set(e.id, i))
    model.links.forEach(({ from }, i) => {
      const list = outgoing.get(from)
      if (list) list.push(i)
      else outgoing.set(from, [i])
    })
    index = { order, outgoing }
    windowIndexes.set(model, index)
  }
  return index
}

export function mapWindow(
  model: ReturnType<typeof knowledgeMap>,
  matches: Entry[],
  selected?: string,
  priority: readonly string[] = [],
  limit = 180,
) {
  // Keep ordinary views bounded. An incident can reserve extra slots for impacted services.
  if (matches === model.all && matches.length <= limit) {
    return { nodes: matches.slice(), links: model.links.slice() }
  }
  const ids = new Set<string>()
  const index = windowIndex(model)
  const slot = matches.length === model.all.length ? 'full' : 'search'
  if (matches.length > limit && index[slot]?.matches !== matches) {
    index[slot] = rankMatches(model, matches)
  }
  const ranking = matches.length > limit ? index[slot] : undefined
  const ranked = ranking?.ranked ?? matches
  if (selected && model.entries.has(selected)) {
    ids.add(selected)
    const adjacent = new Set(model.neighbors.get(selected)!.map((n) => n.id))
    // Preserve already-visible neighbors when the degree itself exceeds the cap.
    if (adjacent.size + ids.size > limit) {
      for (const e of ranked) {
        if (ids.size >= limit) break
        if (adjacent.has(e.id)) ids.add(e.id)
      }
    }
    for (const id of adjacent) {
      if (ids.size >= limit) break
      ids.add(id)
    }
  }
  for (const id of priority) {
    if (ids.size >= limit) break
    if (model.entries.has(id)) ids.add(id)
  }
  if (ranking && ids.size < limit) {
    // Degree alone hides small domains and leaves isolated dots when their
    // neighbors fall below the cutoff. Reserve a pair per domain first.
    const { allowed, domainCount } = ranking
    const groups = new Set<Domain>()
    function pair(e: Entry) {
      if (ids.has(e.id)) return true
      const adjacent = model.neighbors.get(e.id)!
      if (!adjacent.some((n) => ids.has(n.id))) {
        if (ids.size + 2 > limit) return false
        const other = adjacent.find((n) => allowed.has(n.id))
        if (!other) return false
        ids.add(other.id)
      }
      ids.add(e.id)
      return true
    }
    for (const e of ranked) {
      if (ids.size >= limit || groups.size === domainCount) break
      if (!groups.has(e.group) && pair(e)) groups.add(e.group)
    }
    for (const e of ranked) {
      if (ids.size >= limit) break
      pair(e)
    }
  }
  // Fill remaining slots without changing the ordering of the chart.
  for (const e of ranked) {
    if (ids.size >= limit) break
    ids.add(e.id)
  }

  // When most of a dense graph fits, a single ordered pass avoids sorting its edges.
  if (ids.size * 2 >= model.all.length) {
    return {
      nodes: model.all.filter((e) => ids.has(e.id)),
      links: model.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
    }
  }
  // Use original offsets, not traversal order. Indexing only the source retains
  // every parallel and reverse edge exactly once, including self-links.
  const positions: number[] = []
  const offsets: number[] = []
  for (const id of ids) {
    const position = index.order.get(id)
    if (position !== undefined) positions.push(position)
    for (const i of index.outgoing.get(id) ?? []) {
      if (ids.has(model.links[i].to)) offsets.push(i)
    }
  }
  positions.sort((a, b) => a - b)
  offsets.sort((a, b) => a - b)
  return { nodes: positions.map((i) => model.all[i]), links: offsets.map((i) => model.links[i]) }
}
