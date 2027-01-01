import test from 'node:test'
import assert from 'node:assert/strict'
import { knowledgeMap, conceptId, domains } from '../src/domains/workspace/knowledgeMap.ts'
import { traceGraph } from '../src/domains/workspace/knowledgeTrace.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readingSource } from '../src/shell/agentContext.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { sampleDevelopment } from '../src/domains/workspace/sampleFlow.ts'
import { proof } from './graph-retrieval-fixture.mjs'
const today = '2026-12-28'
const now = new Date(today + 'T09:40').getTime()
const { items } = exampleData(today)
const page = readRoute('#/knowledge').page
const example = sampleDevelopment(items, now)
const pr = example.pulls.find((p) => p.number === 101)
const pull = conceptId('pull request', 'span-example/payments#101')
const requirement = conceptId('requirement', 'Trace payment captures')
const model = (development, claims = [], rows = items) =>
  knowledgeMap(rows, claims, undefined, 'workspace', development)
const predicates = (data) => new Set(data.graphTrace.path.map((s) => s.relation))

test('a branch question resolves the current group and members when sent', () => {
  const group = { domain: 'Code', branch: 'Pull request' }
  const graphNode = {
    id: 'branch:' + JSON.stringify([group.domain, group.branch]),
    label: 'Code / Pull request',
    group,
    page,
    now,
    example: true,
  }
  const ask = (development, target = graphNode) =>
    evidence(readingSource({ items, page, today, development, graphNode: target }), 'Investigate this branch')
      .graphTrace
  const trace = ask(example)
  assert.equal(trace.origin.type, 'branch')
  assert.ok(trace.origin.members.includes('span-example/payments#101'))
  assert.ok(trace.origin.members.includes('span-example/payments#201'))
  assert.ok(trace.path.length > 0 && trace.path.length <= 8)
  assert.deepEqual(ask({ pulls: [pr], now }).origin.members, ['span-example/payments#101'])
  assert.throws(() => ask(undefined), /branch is no longer available/)
  assert.throws(
    () => ask(example, { ...graphNode, group: { ...group, domain: 'Operations' } }),
    /branch is no longer available/,
  )
})

test('domain questions include multiple branches and stay scoped to the attached domain', () => {
  const domain = 'Code'
  const graphNode = { id: 'domain:' + domain, label: domain, group: { domain }, page, now, example: true }
  const ask = (development) =>
    evidence(readingSource({ items, page, today, development, graphNode }), 'Investigate this domain')
      .graphTrace
  const trace = ask(example)
  const entries = model(example).all.filter((e) => e.group === domain)
  assert.equal(trace.origin.type, 'domain')
  assert.equal(trace.origin.title, domain)
  assert.equal(trace.origin.memberCount, entries.length)
  assert.equal(trace.partial, true)
  assert.equal(trace.origin.members.length, 8)
  assert.deepEqual(
    new Set(entries.filter((e) => trace.origin.members.includes(e.label)).map((e) => e.branch)),
    new Set(entries.map((e) => e.branch)),
  )
  assert.ok(trace.path.length && trace.path.every((e) => e.from.domain === domain || e.to.domain === domain))
  assert.throws(() => ask(undefined), /domain is no longer available/)
})

test('the example ring and Agent trace an explicit requirement through verification and production', () => {
  const graph = model(example)
  const run = conceptId('test run', 'Payments QA 101')
  const check = conceptId('test case', 'Capture audit check')
  assert.equal(graph.neighbors.get(run).find((n) => n.id === check)?.label, 'passed')
  assert.equal(graph.neighbors.get(check).find((n) => n.id === run)?.label, '← passed')
  assert.equal(domains.length, 12)
  for (const group of ['Product', 'Code', 'Architecture', 'QA', 'CI/CD'])
    assert.ok(graph.all.some((e) => e.group === group))
  const result = traceGraph(graph, { mode: 'Path', from: requirement, to: 'ops-release-1', people: false })
  assert.deepEqual(
    result.steps.map((s) => s.link.predicate),
    ['implements', 'mergedAs', 'rollsOut'],
  )
  const source = { items, page, today, development: example }
  const answer = evidence(source, 'Did Trace payment captures ship to production?')
  assert.equal(answer.graphTrace.example, true)
  for (const key of [
    'implements',
    'mergedAs',
    'builtFrom',
    'testsBuild',
    'passedTest',
    'producesArtifact',
    'packagesArtifact',
    'rollsOut',
    'deployedTo',
  ])
    assert.ok(predicates(answer).has(key), key)
  assert.ok(answer.records.some((r) => r.environment === 'Production' && r.outcome === 'Deployed'))
  assert.ok(!JSON.stringify(answer).includes('span-example/payments#201'))
  assert.ok(JSON.stringify(answer).length <= 10500)
  const pinned = readingSource({
    ...source,
    graphNode: { id: requirement, label: 'Trace payment captures', page, now, example: true },
  })
  assert.ok(predicates(evidence(pinned, 'Investigate this node and its connections')).has('rollsOut'))
})

test('a busy requirement preserves connected shipping and QA evidence ahead of nearby details', () => {
  const checks = Array.from({ length: 32 }, (_, i) =>
    proof('check-' + i, 'Extra check ' + i, 'test case', 'verifies', 'Trace payment captures', 'requirement'),
  )
  const question =
    'Did Trace payment captures reach production? Trace the pull request, QA, release, deployment and service.'
  for (const claims of [checks, checks.toReversed()]) {
    const answer = evidence({ items, page, today, development: example, claims }, question)
    const { path, partial } = answer.graphTrace
    assert.ok(partial)
    assert.ok(path.length <= 24 && JSON.stringify(path).length <= 4800)
    assert.ok(JSON.stringify(answer).length <= 10500)
    const connected = new Set(['Trace payment captures'])
    for (const { from, to } of path) {
      assert.ok(connected.has(from.title) || connected.has(to.title))
      connected.add(from.title).add(to.title)
    }
    for (const key of [
      'implements',
      'mergedAs',
      'builtFrom',
      'testsBuild',
      'passedTest',
      'producesArtifact',
      'packagesArtifact',
      'rollsOut',
      'targetsEnvironment',
      'deployedTo',
    ])
      assert.ok(predicates(answer).has(key), key)
    assert.ok(
      path.some(
        (e) =>
          e.from.href === '#/deployments/ops-release-1' &&
          e.relation === 'deployedTo' &&
          e.to.title === 'Payment gateway',
      ),
    )
    assert.ok(answer.records.some((r) => r.environment === 'Production' && r.outcome === 'Deployed'))
    assert.ok(!JSON.stringify(answer).includes('span-example/payments#201'))
  }
})

test('a past-tense shipping question cannot substitute other deployments in the same environment', () => {
  const claims = [
    proof('other', 'Unrelated API', 'api', 'runs on', 'Production', 'environment', {
      temporalStatus: 'current',
    }),
    proof(
      'rollout',
      'Payments ' + items.find((r) => r.id === 'ops-release-1').title,
      'release',
      'packages',
      'payments-image-101',
      'artifact',
      { temporalStatus: 'current' },
    ),
  ]
  const answer = evidence(
    { items, page, today, development: example, claims },
    'Did Trace payment captures reach Production?',
  )
  assert.doesNotMatch(JSON.stringify(answer), /Unrelated API/)
  assert.equal(answer.knowledge.length, 1)
  assert.equal(answer.graphTrace.path[answer.knowledge[0].steps[0] - 1].relation, 'packagesArtifact')
})

test('a feature can reach its project owner and objective without crossing into sibling features', () => {
  const spec = (label) =>
    proof(label, 'Payment migration', 'project', 'specifies', label, 'feature', { subjectId: 'migrate' })
  const claims = [spec('Capture logging'), spec('Other feature')]
  const answer = evidence(
    { items, page, today, development: example, claims },
    'Which project specifies Capture logging, who owns it and what objective does it support?',
  )
  const path = answer.graphTrace.path
  assert.ok(
    path.some(
      (e) => e.from.title === 'Payment migration' && e.relation === 'ownedBy' && e.to.title === 'Leo Tran',
    ),
  )
  assert.ok(
    path.some(
      (e) =>
        e.from.title === 'Payment migration' &&
        e.relation === 'supports' &&
        e.to.title === 'Reduce checkout failures',
    ),
  )
  assert.doesNotMatch(JSON.stringify(answer), /Other feature/)
})

test('corroborated facts join live Flow records and disappear with their sources', () => {
  const development = { pulls: [pr], now }
  const fact = {
    id: 'req',
    app: 'slack',
    title: 'Release notes',
    url: '',
    approved: true,
    automatic: true,
    relation: 'custom',
    subject: 'span-example/payments#101',
    object: 'REQ-42',
    pattern: { from: 'pull request', verb: 'implements', to: 'requirement' },
    definition: { status: 'certified', builtin: 'implements', aliases: [] },
    quote: 'span-example/payments#101 implements REQ-42.',
  }
  const source = { page, items, today, development, claims: [fact] }
  const answer = evidence(source, 'Did REQ-42 reach production?')
  assert.ok(predicates(answer).has('rollsOut'))
  assert.equal(answer.knowledge[0].quote, fact.quote)
  assert.equal(answer.graphTrace.path[answer.knowledge[0].steps[0] - 1].relation, 'implements')
  assert.ok(!JSON.stringify(answer).includes(pr.title))
  for (const claims of [
    [],
    [{ ...fact, approved: false }],
    [{ ...fact, conflict: true }],
    [{ ...fact, temporalStatus: 'past' }],
  ])
    assert.ok(!model(development, claims).entries.has(conceptId('requirement', 'REQ-42')))
  assert.ok(!model(undefined).entries.has(pull))
})

test('production matching rejects ambiguous or late merges, failed releases and unlinked private work', () => {
  const release = items.find((r) => r.id === 'ops-release-1')
  const project = (pulls, patch = {}) =>
    model(
      { pulls, now },
      [],
      items.map((r) => (r !== release ? r : { ...r, deployment: { ...r.deployment, ...patch } })),
    )
  for (const graph of [
    project([pr, { ...pr, number: 99 }]),
    project([{ ...pr, merged: Math.ceil(release.deployment.at / 1000) + 1 }]),
    project([pr], { outcome: 'Pipeline failed' }),
    project([pr], { outcome: 'Rolled back' }),
    project([pr], { at: now + 1 }),
    project([{ ...pr, repo: 'else/payments' }]),
  ])
    assert.ok(!graph.links.some((l) => l.predicate === 'rollsOut'))
  const open = example.pulls.find((p) => p.number === 201)
  const privateRows = items.map((r) => (r.id === 'pay-retries' ? { ...r, sourceId: 'missing' } : r))
  assert.ok(
    !model({ pulls: [open], now }, [], privateRows).entries.has(
      conceptId('pull request', 'span-example/payments#201'),
    ),
  )
})

test('follow-up instructions to connect lifecycle evidence keep the original shipping subject', () => {
  const result = evidence(
    { items, page, today, development: example },
    'Did Trace payment captures ship? Connect the implementing PR to the build and production service.',
  )
  assert.equal(result.graphTrace.mode, 'Related')
  assert.equal(result.graphTrace.origin.title, 'Trace payment captures')
  for (const link of ['implements', 'mergedAs', 'builtFrom', 'deployedTo'])
    assert.ok(predicates(result).has(link), link)
})
