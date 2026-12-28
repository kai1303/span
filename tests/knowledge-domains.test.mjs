import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../src/domains/workspace/ontology.ts'
import { graphTypes, signatures, graphSignature } from '../src/domains/workspace/graphSchema.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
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

test('the four built-in domains and directed predicates share one catalog and work without native records', () => {
  const table = catalog([], { claims })
  assert.equal(table.Entities.length, 34)
  assert.equal(table.Relationships.length, 37)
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
  const answer = evidence(source, 'What does Platform Team maintain?')
  assert.equal(answer.graphTrace.origin.domain, 'Organization')
  assert.equal(answer.graphTrace.path[0].to.domain, 'Engineering')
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
