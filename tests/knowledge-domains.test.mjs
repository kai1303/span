import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import assert from 'node:assert/strict'
import { catalog } from '../src/domains/workspace/ontology.ts'
import { graphTypes, signatures, graphSignature } from '../src/domains/workspace/graphSchema.ts'
import { knowledgeMap, domains, mapWindow, visibleGraph } from '../src/domains/workspace/knowledgeMap.ts'
import { traceGraph } from '../src/domains/workspace/knowledgeTrace.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'

const claim = (id, from, subject, verb, to, object, app = 'slack') => ({
  app,
  id,
  subject,
  object,
  title: app === 'slack' ? 'Mention · billing · Ari' : 'Meet · Weekly review',
  quote: [subject, verb, object].join(' '),
  pattern: { from, verb, to },
  relation: 'custom',
  approved: true,
  automatic: true,
  revision: app,
  url: app === 'slack' ? 'https://example.slack.com/archives/C123/p1234?thread_ts=10.001' : '',
  definition: { status: 'certified', version: 1, aliases: [], description: 'Verified', at: 0 },
})
const team = claim('s', 'team', 'Platform Team', 'maintains', 'repository', 'Ledger Repo')
const repo = claim('repo', 'api', 'Ledger API', 'is implemented in', 'repository', 'Ledger Repo')
const topic = claim('term', 'definition', 'Latency definition', 'defines', 'concept', 'Latency')
const claims = [
  team,
  repo,
  topic,
  { ...team, app: 'googlemeet', title: 'Standup', id: 'm', revision: 'meet', url: '' },
]
const source = { page: readRoute('#/knowledge').page, claims, items: [], today: '2026-12-27' }

test('the built-in domains and directed predicates share one catalog and work without native records', () => {
  const table = catalog([], { claims })
  assert.equal(table.Entities.length, 86)
  assert.equal(table.Relationships.length, 114)
  assert.equal(table.Discovery.length, 0)
  for (const [kind, group] of graphTypes) {
    assert.equal(table.Entities.find((e) => e.id === kind).detail, group)
  }
  for (const spec of signatures) {
    assert.ok(table.Relationships.some((r) => r.id === spec.id))
    const p = { from: spec.from[0] === '*' ? 'topic' : spec.from[0], verb: spec.verb, to: spec.to[0] }
    assert.equal(graphSignature(p)?.id, spec.id)
    const graph = knowledgeMap([], [claim('test', p.from, 'Alpha', p.verb, p.to, 'Beta')])
    if (graphTypes.has(p.from) && graphTypes.has(p.to))
      assert.ok(graph.links.some((l) => l.predicate === spec.id))
  }
  assert.equal(table.Entities.find((e) => e.id === 'team').samples.length, 1)
  assert.equal(table.Relationships.find((e) => e.id === 'maintains').samples.length, 1)
  assert.equal(table.Entities.find((e) => e.id === 'message').samples.length, 1)
  assert.equal(table.Entities.find((e) => e.id === 'transcript').samples.length, 1)
  assert.equal(table.Entities.find((e) => e.id === 'conversation').samples.length, 2)
  assert.equal(table.Entities.find((e) => e.id === 'channel').samples[0].label, '#billing')
  assert.equal(table.Entities.find((e) => e.id === 'api').label, 'API')
})

test('paths cross multiple domains without treating co-mentions as relationships', () => {
  const model = knowledgeMap([], claims)
  const id = (name) => model.all.find((e) => e.label === name).id
  const path = (to) =>
    traceGraph(model, { from: id('Platform Team'), to: id(to), people: true, mode: 'Path' })
  assert.deepEqual(
    path('Ledger API').steps.map((s) => s.link.predicate),
    ['maintains', 'implementedIn'],
  )
  assert.equal(path('Ledger API').steps[0].link.evidence.length, 2)
  assert.equal(path('Latency').steps.length, 0)
  assert.deepEqual(
    path('#billing').steps.map((s) => s.link.predicate),
    ['mentionedIn', 'postedIn', 'postedIn'],
  )
  const revised = knowledgeMap(
    [],
    claims.filter((c) => c.app !== 'slack'),
  )
  assert.ok(!revised.all.some((n) => n.type === 'message' || n.type === 'channel'))
  assert.equal(
    knowledgeMap(
      [],
      claims.map((c) => ({ ...c, approved: false })),
    ).all.length,
    0,
  )
})

test('[documents] approved page evidence never creates Slack messages or conversations', () => {
  for (const app of ['notion', 'confluence']) {
    const page = { ...team, app, title: 'Team handbook', revision: app, url: '' }
    const graph = knowledgeMap([], [page])
    assert.ok(graph.entries.has('evidence:s'))
    assert.ok(!graph.all.some((n) => ['message', 'channel', 'conversation', 'transcript'].includes(n.type)))
    assert.equal(knowledgeMap([], [{ ...page, approved: false }]).entries.size, 0)
  }
})

test('agent follows named graph entities, cites fresh evidence, and preserves endpoint direction', () => {
  const result = evidence(source, 'How is Platform Team connected to Ledger API?')
  assert.deepEqual(
    result.graphTrace.path.map((s) => [s.from.title, s.relation, s.to.title]),
    [
      ['Platform Team', 'maintains', 'Ledger Repo'],
      ['Ledger API', 'implementedIn', 'Ledger Repo'],
    ],
  )
  assert.equal(result.knowledge.length, 3)
  const reverse = evidence(source, 'How is Ledger API connected to Platform Team?')
  assert.equal(reverse.graphTrace.origin.title, 'Ledger API')
  assert.equal(reverse.graphTrace.path[0].relation, 'implementedIn')
  const answer = evidence(source, 'What does Platform Team maintain?')
  assert.equal(answer.graphTrace.origin.domain, 'People')
  assert.equal(answer.graphTrace.path[0].to.domain, 'Code')
  const channel = knowledgeMap([], claims).all.find((e) => e.type === 'channel')
  const selected = { ...source, view: { page: 'knowledge', selectedConceptId: channel.id, rows: [] } }
  assert.equal(evidence(selected, 'Explain').graphTrace.origin.title, '#billing')
  assert.equal(evidence({ ...selected, claims: [] }, 'Explain').graphTrace.unavailable, true)
  assert.equal(
    evidence(
      { ...source, claims: claims.map((c) => ({ ...c, approved: false })) },
      'What does Platform Team maintain?',
    ).graphTrace,
    undefined,
  )
  assert.equal(
    evidence({ ...source, page: { ...source.page, group: 'Insights' } }, 'What does Platform Team maintain?')
      .graphTrace,
    undefined,
  )
})

test('aliases preserve original evidence, match agent questions and never produce a self-link', () => {
  const alias = claim('alias', 'api', 'Billing API', 'is also known as', 'api', 'PayEdge')
  alias.definition.builtin = 'alsoKnownAs'
  alias.canonicalObject = 'Billing API'
  const runs = claim('deploy', 'api', 'PayEdge', 'runs on', 'environment', 'Staging')
  runs.canonicalSubject = 'Billing API'
  const claims = [alias, runs]
  const graph = knowledgeMap([], claims)
  const apis = graph.all.filter((e) => e.type === 'api')
  assert.equal(apis.length, 1)
  assert.deepEqual(apis[0].aliases, ['PayEdge'])
  assert.ok(graph.searchIndex.get(apis[0].id).includes('payedge'))
  assert.ok(!graph.links.some((l) => l.from === l.to))
  const result = evidence({ ...source, claims }, 'Where does PayEdge run?')
  assert.equal(result.graphTrace.origin.title, 'Billing API')
  assert.deepEqual(result.graphTrace.origin.aliases, ['PayEdge'])
  assert.ok(
    result.knowledge.some(
      (c) => c.quote === 'PayEdge runs on Staging' && c.canonicalSubject === 'Billing API',
    ),
  )
  assert.ok(result.knowledge.some((c) => c.quote === alias.quote))
  const conflict = { ...alias, conflict: true }
  assert.equal(knowledgeMap([], [conflict]).all.length, 0)
  const second = claim('other', 'repository', 'PayEdge', 'contains', 'component', 'Logger')
  assert.equal(
    evidence({ ...source, claims: [...claims, second] }, 'Where does PayEdge run?').graphTrace,
    undefined,
  )
})

test('only live facts can create paths and dated questions receive scoped history', () => {
  const department = (name, temporalStatus, validFrom, validUntil) => ({
    ...claim(name, 'team', 'Platform Team', 'is part of', 'department', name),
    temporalStatus,
    validFrom,
    validUntil,
  })
  const claims = [
    department('Operations', 'past', '2024-01-01', '2025-01-01'),
    department('Product', 'current', '2025-01-01', '2028-01-01'),
    department('Engineering', 'scheduled', '2028-01-01'),
    { ...department('Other', 'past', '2022-01-01'), subject: 'Another Team' },
  ]
  const graph = knowledgeMap([], claims)
  assert.deepEqual(
    graph.all.filter((e) => e.type === 'department').map((e) => e.label),
    ['Product'],
  )
  const current = evidence({ ...source, claims }, 'Which department is Platform Team in?')
  assert.deepEqual(
    current.knowledge.map((c) => c.object),
    ['Product'],
  )
  const timeline = evidence({ ...source, claims }, 'What was the history of Platform Team?')
  assert.deepEqual(
    new Set(timeline.knowledge.map((c) => c.object)),
    new Set(['Operations', 'Product', 'Engineering']),
  )
  assert.equal(timeline.knowledge.find((c) => c.object === 'Operations').validUntil, '2025-01-01')
  const asOf = evidence({ ...source, claims }, 'Which department was Platform Team in as of 2024-03-01?')
  assert.equal(asOf.knowledge[0].object, 'Operations')
  const restricted = evidence(
    { ...source, claims, page: { ...source.page, group: 'Insights' } },
    'History of Platform Team',
  )
  assert.deepEqual(restricted.knowledge, [])
})

test('all twelve sectors include approved source and concept entities without duplicate citations', () => {
  assert.deepEqual(domains, [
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
  ])
  const full = knowledgeMap([], claims)
  const graph = visibleGraph(full)
  assert.deepEqual(
    graph.all,
    full.all.filter((e) => !e.claim),
  )
  assert.ok(graph.all.some((e) => e.group === 'Knowledge' && e.type === 'concept'))
  assert.ok(graph.all.some((e) => e.group === 'Communication' && e.type === 'channel'))
  const selected = graph.all.find((n) => n.type === 'repository')
  const focused = mapWindow(graph, [selected], selected.id)
  assert.equal(focused.nodes.length, 5)
  assert.equal(focused.links.length, 7)
  assert.equal(focused.links.find((e) => e.predicate === 'maintains').evidence.length, 2)
  for (const e of graph.all) for (const n of graph.neighbors.get(e.id)) assert.ok(graph.entries.has(n.id))
  assert.equal(graph.searchIndex.size, graph.all.length)
  const concept = full.all.find((e) => e.label === 'Latency')
  const result = evidence(
    { ...source, view: { page: 'knowledge', selectedConceptId: concept.id, rows: [] } },
    'Explain',
  )
  assert.equal(result.graphTrace.origin.title, 'Latency')
  assert.ok(result.knowledge.some((c) => c.quote === topic.quote))
})

test('EM places meetings under Communication and separates design, runtime and operations', () => {
  const items = ['service', 'deployment', 'incident', 'meeting', 'project'].map((kind) => ({
    ...draftItem(kind),
    id: kind,
    title: kind,
  }))
  items.at(-1).sourceId = 'meeting'
  const full = knowledgeMap(items, [])
  const graph = visibleGraph(full)
  assert.equal(full.entries.get('meeting').group, 'Communication')
  assert.ok(full.neighbors.get('meeting').length)
  assert.ok(graph.entries.has('meeting'))
  assert.deepEqual(graph.neighbors.get('project'), [{ id: 'meeting', label: 'Source' }])
  const table = catalog(items)
  assert.ok(table.Entities.every((r) => domains.includes(r.detail)))
  for (const [domain, kinds] of Object.entries({
    Architecture: ['service', 'microservice', 'queue', 'cache', 'data flow', 'external dependency'],
    Infrastructure: ['environment', 'pod', 'node', 'container', 'vpc', 'load balancer', 'dns'],
    Operations: [
      'incident',
      'alert',
      'runbook',
      'symptom',
      'resolution',
      'slo',
      'sla',
      'error budget',
      'root cause',
      'postmortem',
      'on-call rotation',
    ],
    'CI/CD': ['deployment'],
  }))
    for (const kind of kinds) assert.equal(table.Entities.find((e) => e.id === kind)?.detail, domain, kind)
})

test('EM agent can trace a worker through the queue to a service objective with verified sources', () => {
  const facts = [
    claim('queue', 'microservice', 'Receipt worker', 'consumes from', 'queue', 'Payment events'),
    claim('target', 'microservice', 'Receipt worker', 'has an slo', 'slo', 'Receipt latency', 'googlemeet'),
    claim('budget', 'slo', 'Receipt latency', 'defines', 'error budget', 'Receipt allowance', 'googlemeet'),
  ]
  const graph = visibleGraph(knowledgeMap([], facts))
  const id = (label) => graph.all.find((e) => e.label === label).id
  assert.deepEqual(
    traceGraph(graph, {
      mode: 'Path',
      from: id('Payment events'),
      to: id('Receipt allowance'),
      people: false,
    }).steps.map((s) => s.link.predicate),
    ['consumesFrom', 'serviceTarget', 'errorBudget'],
  )
  const result = evidence({ ...source, claims: facts }, 'What depends on Payment events?')
  assert.ok(result.graphTrace.path.some((s) => s.relation === 'consumesFrom'))
  assert.ok(result.knowledge.some((c) => c.quote === facts[0].quote))
})

test('every workspace kind has a sector, branch, inspectable node and finite layout position', async () => {
  const { kinds } = await import('../src/workspace.ts')
  const { personalGraph } = await import('../src/domains/workspace/personalGraph.ts')
  const { radialLayout } = await import('../src/design-system/radialLayout.ts')
  const items = kinds.map((kind) => ({ ...draftItem(kind), id: kind, title: 'Title of ' + kind }))
  const full = personalGraph(knowledgeMap(items, []), items)
  const graph = visibleGraph(full)
  const ontology = catalog(items)
  const { positions } = radialLayout(graph.all)
  assert.equal(graph.all.length, kinds.length)
  for (const kind of kinds) {
    const e = graph.entries.get(kind)
    assert.ok(domains.includes(e.group))
    assert.ok(e.branch)
    const { x, y } = positions.get(kind)
    assert.ok(Number.isFinite(x) && Number.isFinite(y))
    const row = ontology.Entities.find((r) => r.id === kind)
    assert.equal(row.detail, e.group)
    assert.deepEqual(
      row.samples.map((s) => s.id),
      [kind],
    )
  }
})

test('private nodes use only reference links and never mutate the indexed snapshot', async () => {
  const { hiringReferences } = await import('../src/domains/hiring/graphReferences.ts')
  const { personalGraph, privateMatches } = await import('../src/domains/workspace/personalGraph.ts')
  const { projectKnowledge } = await import('../src/domains/workspace/search/knowledge.ts')
  const item = (kind, id, extra) => ({ ...draftItem(kind), id, title: 'Secret ' + id, ...extra })
  const hiring = hiringReferences([
    item('position', 'opening'),
    item('candidate', 'applicant', {
      candidate: { positionId: 'opening', memberId: 'lead', email: 'Secret email' },
    }),
  ])
  const items = [
    item('person', 'lead', { title: 'Lead' }),
    item('meeting', 'sync', { category: '1:1', people: ['lead'] }),
    item('growth', 'note', { sourceId: 'sync', people: ['lead'] }),
    item('issue', 'action', { sourceId: 'note' }),
    item('document', 'orphan', { sourceId: 'gone' }),
    item('report', 'report'),
  ]
  const base = knowledgeMap(items, [{ ...team, subjectId: 'action' }])
  const before = projectKnowledge(base).rows
  const graph = personalGraph(base, items, hiring)
  assert.equal(graph.entries.size, 8)
  assert.deepEqual(
    graph.neighbors.get('applicant').map((e) => e.id),
    ['opening', 'lead'],
  )
  assert.deepEqual(graph.neighbors.get('orphan'), [])
  assert.equal(graph.links.filter((e) => e.from === 'action' && e.to === 'note').length, 1)
  assert.equal(traceGraph(graph, { mode: 'Path', from: 'action', to: 'sync', people: true }).steps.length, 2)
  assert.deepEqual(
    privateMatches(graph.all, '1:1').map((e) => e.id),
    ['sync'],
  )
  assert.deepEqual(
    privateMatches(graph.all, 'candidate', 'People').map((e) => e.id),
    ['applicant'],
  )
  assert.equal(privateMatches(graph.all, 'Secret').length, 0)
  assert.doesNotMatch(JSON.stringify([graph.all, graph.links, hiring]), /Secret/)
  assert.deepEqual(projectKnowledge(base).rows, before)
  assert.deepEqual(base.neighbors.get('lead'), [])
  assert.deepEqual(
    base.all.map((e) => e.id),
    ['lead'],
  )
  const busy = Array.from({ length: 220 }, (_, i) => item('issue', 'active' + i, { owner: 'lead' }))
  const all = items.concat(busy)
  const large = personalGraph(knowledgeMap(all, []), all, hiring)
  const { overviewPriority } = await import('../src/domains/workspace/knowledgePresentation.ts')
  const priority = overviewPriority(large, large.all)
  const overview = mapWindow(large, large.all, undefined, priority)
  assert.deepEqual(new Set(overview.nodes.map((e) => e.type)), new Set(large.all.map((e) => e.type)))
  const window = mapWindow(large, large.all, 'orphan', priority)
  assert.equal(window.nodes.length, 180)
  assert.ok(window.nodes.some((e) => e.id === 'orphan'))
})

test('the ontology includes observed Factory types and their live graph nodes', async () => {
  const task = { ...draftItem('issue'), id: 'ticket', title: 'Ship' }
  const repositories = [
    {
      id: 'repo',
      name: 'Store',
      github: null,
      sessions: [{ id: 'run', stage: 'review', task: task.id, approved: 1 }],
    },
  ]
  const graph = knowledgeMap([task], [], undefined, 'workspace', undefined, repositories)
  const table = catalog([task], undefined, graph)
  for (const kind of ['factory session', 'specification']) {
    const row = table.Entities.find((e) => e.id === kind)
    assert.equal(row.detail, 'Delivery')
    assert.ok(graph.entries.has(row.samples[0].id))
  }
})
