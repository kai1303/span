import test from 'node:test'
import assert from 'node:assert/strict'
import { requestBody } from '../src/shell/agentClient.ts'
import { readingSource } from '../src/shell/agentContext.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { item, proof, storefront, claims, source } from './graph-retrieval-fixture.mjs'
const ask = (question, patch = {}, agent = 'codex') =>
  requestBody({ ...source, ...patch }, { attached: true, question, history: [] }, agent).context

test('a graph menu question keeps the chosen node, refreshes evidence and never falls back to another selection', () => {
  const model = knowledgeMap(source.items, claims)
  const billing = model.all.find((entry) => entry.label === 'Billing API')
  const other = source.items[0]
  const pin = (entry) =>
    readingSource(
      { ...source, graphNode: { id: entry.id, label: entry.label, page: source.page } },
      { page: 'knowledge', layout: 'Path', focus: other, trace: { from: other.id, mode: 'Path' } },
      other,
    )
  const target = pin(billing)
  const result = ask('What about Archive Team?', target)
  assert.equal(result.graphTrace.origin.title, 'Billing API')
  assert.deepEqual(
    result.graphTrace.path.map((link) => link.relation),
    ['calls', 'calls', 'mentionedIn'],
  )
  assert.equal(result.currentRecord, undefined)
  assert.doesNotMatch(JSON.stringify(result), /Archive Team|DO NOT SEND/)
  const proofNode = pin(model.entries.get('evidence:first'))
  const evidence = ask('Explain the link', proofNode)
  assert.equal(evidence.knowledge.length, 1)
  assert.equal(evidence.knowledge[0].quote, 'Checkout API calls Billing API.')
  assert.throws(() => ask('Explain it', { ...proofNode, claims: [] }), /no longer available/)
  assert.throws(() => ask('Explain it', { ...target, claims: [] }), /no longer available/)
  assert.equal(requestBody(target, { question: 'Detached', attached: false }).context, undefined)
})

test('a downstream question finds a team three hops away and binds every quote to its directed step', () => {
  for (const agent of ['codex', 'gemini', 'claude', 'opencode']) {
    const result = ask('Which teams depend on Billing API?', {}, agent)
    assert.equal(result.graphTrace.mode, 'Related')
    assert.equal(result.graphTrace.origin.title, 'Billing API')
    assert.deepEqual(
      result.graphTrace.path.map((e) => [e.from.title, e.relation, e.to.title]),
      [
        ['Checkout API', 'calls', 'Billing API'],
        ['Storefront', 'calls', 'Checkout API'],
        ['Commerce Team', 'maintains', 'Storefront'],
      ],
    )
    assert.deepEqual(
      result.knowledge.map((c) => [c.steps, c.app]),
      [
        [[1], 'slack'],
        [[2], 'googlemeet'],
        [[3], 'documents'],
      ],
    )
    assert.doesNotMatch(JSON.stringify(result), /Archive|DO NOT SEND|one-shared-message/)
    const forward = ask('What does Billing API call?', {}, agent)
    assert.deepEqual(
      forward.graphTrace.path.map((e) => e.to.title),
      ['Archive API'],
    )
  }
})

test('text search can start from a symptom inside a verified excerpt and continue to a maintainer', () => {
  const q = 'Which team handles the retry storm?'
  const result = ask(q, {
    claims: [
      { ...storefront, id: 'first-copy', quote: 'Storefront calls Checkout API.', app: 'slack' },
      ...claims,
    ],
  })
  assert.equal(result.knowledge[0].quote, storefront.quote)
  assert.ok(result.graphTrace.path.some((e) => e.from.title === 'Commerce Team'))
  assert.doesNotMatch(JSON.stringify(result), /Archive Team|DO NOT SEND/)
  const noProof = ask(q, { claims: claims.map((c) => (c === storefront ? { ...c, approved: false } : c)) })
  assert.equal(noProof.graphTrace, undefined)
  assert.deepEqual(noProof.knowledge, [])
})

test('a department lookup follows the owning team without crossing to other services', () => {
  const items = [item('service', 'gateway', 'Gateway'), item('service', 'unrelated', 'Other service')]
  const claims = [
    proof('g', 'Edge Team', 'team', 'maintains', 'Gateway', 'service', { objectId: 'gateway' }),
    proof('d', 'Edge Team', 'team', 'is part of', 'Engineering', 'department'),
    proof('o', 'Edge Team', 'team', 'maintains', 'Other service', 'service', { objectId: 'unrelated' }),
  ]
  const result = ask('Who maintains Gateway and which department is that team part of?', { items, claims })
  assert.deepEqual(
    result.graphTrace.path.map((e) => e.relation),
    ['maintains', 'partOf'],
  )
  assert.doesNotMatch(JSON.stringify(result), /Other service/)
})

test('the same path can combine workspace links with extracted relationships', () => {
  const items = [
    item('service', 'ledger', 'Ledger'),
    item('service', 'gateway', 'Gateway', { service: { dependencies: ['ledger'] } }),
  ]
  const claims = [proof('g', 'Edge Team', 'team', 'maintains', 'Gateway', 'service', { objectId: 'gateway' })]
  const result = ask('Which teams are affected downstream of Ledger?', { items, claims })
  assert.deepEqual(
    result.graphTrace.path.map((e) => e.relation),
    ['dependsOn', 'maintains'],
  )
  assert.equal(result.graphTrace.path[0].from.href, '#/services/gateway')
  assert.deepEqual(result.knowledge[0].steps, [2])
  assert.doesNotMatch(
    JSON.stringify(ask('Which teams are affected downstream of Ledger?', { items: [items[0]], claims })),
    /Edge Team/,
  )
})

test('unavailable evidence, private views and co-mentions cannot complete a chain', () => {
  const q = 'Which teams depend on Billing API?'
  for (const change of [
    { approved: false },
    { temporalStatus: 'past' },
    { temporalStatus: 'scheduled' },
    { conflict: true },
    { definition: { status: 'dismissed' } },
  ]) {
    const result = ask(q, { claims: claims.map((c) => (c === storefront ? { ...c, ...change } : c)) })
    assert.doesNotMatch(JSON.stringify(result), /Commerce Team|retry storm|Archive Team/)
  }
  const items = [
    item('growth', 'secret', 'Private'),
    item('document', 'catalog', 'Private descendant', { sourceId: 'secret' }),
  ]
  assert.doesNotMatch(JSON.stringify(ask(q, { items })), /Commerce Team|Private descendant/)
  assert.equal(ask(q, { page: { ...source.page, group: 'Insights' } }).graphTrace, undefined)
  assert.equal(requestBody(source, { attached: false, question: q }).context, undefined)
  assert.equal(ask(q, { view: { selectedClaimId: 'missing' } }).graphTrace, undefined)
})

test('broad queries diversify across components while keeping the context bounded', () => {
  const claims = Array.from({ length: 100 }, (_, i) =>
    proof('c' + i, 'Team ' + i, 'team', 'maintains', 'Module ' + i, 'component'),
  )
  const result = ask('What are the recurring themes across our workspace?', { claims })
  assert.equal(result.graphTrace.mode, 'Overview')
  assert.equal(result.graphTrace.groups, 100)
  assert.equal(result.graphTrace.path.length, 5)
  assert.equal(result.knowledge.length, 5)
  assert.equal(result.partial, true)
  assert.ok(JSON.stringify(result).length <= 10500)
  assert.ok(JSON.stringify(result.knowledge).length <= 3200)
  assert.equal(ask('Which page am I on?', { claims }).graphTrace, undefined)
})

test('an unbound approved excerpt can answer a text query without inventing an edge', () => {
  const unbound = {
    ...claims.at(-1),
    relation: 'blockedBy',
    pattern: undefined,
    definition: undefined,
    object: 'provider certification',
    quote: 'Checkout API is blocked by provider certification for contactless terminals.',
  }
  const result = ask('What happened with contactless terminals?', { claims: [unbound] })
  assert.equal(result.graphTrace, undefined)
  assert.deepEqual(result.relationships, [])
  assert.equal(result.knowledge[0].quote, unbound.quote)
  assert.deepEqual(
    ask('What happened with contactless terminals?', { claims: [{ ...unbound, approved: false }] }).knowledge,
    [],
  )
})

test('topic retrieval never overrides the active evidence selection or a scoped view', () => {
  const q = 'Which team handles the retry storm?'
  const scoped = ask(q, { view: { page: 'knowledge', rows: [], filters: ['People'] } })
  assert.equal(scoped.graphTrace, undefined)
  assert.deepEqual(scoped.knowledge, [])
  const selected = ask(q, { view: { page: 'knowledge', rows: [], selectedClaimId: 'other' } })
  assert.deepEqual(
    selected.knowledge.map((k) => k.quote),
    [claims[0].quote],
  )
})
