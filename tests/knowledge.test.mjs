import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { loadKnowledge, requestBody } from '../src/shell/agentClient.ts'
import { traceLinks } from '../src/shell/traceLinks.ts'

const claim = {
  id: 'claim',
  app: 'documents',
  title: 'Delivery plan',
  url: '#/documents/plan',
  subject: 'Payment migration',
  subjectId: 'migration',
  relation: 'dependsOn',
  object: 'Ledger',
  objectId: 'ledger',
  approved: true,
  quote: 'Payment migration depends on Ledger.',
  observedAt: 1000,
}
const question = 'What dependencies does this project have?'
function source(claims = [claim]) {
  const { page, id } = readRoute('#/projects/migration')
  const item = { ...draftItem('project'), id, title: claim.subject }
  const items = [
    item,
    { ...draftItem('project'), id: 'ledger', title: 'Ledger' },
    { ...draftItem('document'), id: 'plan', title: 'Delivery plan' },
  ]
  return { page, id, item, items, claims, today: '2026-12-27' }
}

test('reviewed links cite their source and deduplicate graph edges', () => {
  const s = source([claim, { ...claim, id: 'other', app: 'slack', title: 'Mention', url: '' }])
  const context = evidence(s, question)
  assert.deepEqual(context.relationships, [{ from: 0, relation: 'dependsOn', to: 1 }])
  assert.equal(context.knowledge.length, 2)
  assert.equal(context.knowledge[0].quote, claim.quote)
  assert.equal(context.knowledge[0].url, claim.url)
  assert.equal(context.knowledge[0].id, undefined)
  assert.match(traceLinks(s), /Depends on · Ledger/)
  assert.match(traceLinks(s), /Reviewed knowledge[\s\S]*Delivery plan/)
})

test('proposed, private, stale and conflicting evidence stays out of the agent', () => {
  const pending = source([{ ...claim, approved: false }])
  const orphan = source()
  orphan.items[2].sourceId = 'missing'
  const missing = source()
  missing.items[1].id = 'reused-title'
  const conflict = source([{ ...claim, relation: 'ownedBy' }])
  conflict.item.owner = 'other'
  for (const s of [pending, orphan, missing, conflict]) {
    const context = evidence(s, question)
    assert.deepEqual(context.knowledge, [])
    assert.deepEqual(context.relationships, [])
    assert.doesNotMatch(traceLinks(s), /Reviewed knowledge/)
  }
})

test('unresolved evidence stays a quote and cannot bind by title', () => {
  const s = source([{ ...claim, objectId: undefined }])
  const context = evidence(s, question)
  assert.deepEqual(context.relationships, [])
  assert.equal(context.knowledge.length, 1)
  assert.doesNotMatch(traceLinks(s), /Depends on · Ledger/)
})

test('detached questions, examples and restricted tabs do not obtain knowledge', async () => {
  const s = source()
  assert.deepEqual(requestBody(s, { question, attached: false, history: [] }), { question })
  assert.deepEqual(await loadKnowledge('/api/v1/workspaces/example', new AbortController().signal), [])
  s.page = { ...s.page, memberTab: 'growth' }
  assert.deepEqual(evidence(s, question).knowledge, [])
  assert.equal(traceLinks(s), undefined)
  s.page = { ...s.page, memberTab: undefined, group: 'Insights' }
  assert.deepEqual(evidence(s, question).knowledge, [])
})

test('reviewed excerpts share the context budget and report truncation', () => {
  const s = source(
    Array.from({ length: 15 }, (_, i) => ({
      ...claim,
      id: String(i),
      quote: claim.quote + ' detail'.repeat(40),
    })),
  )
  const context = evidence(s, question)
  assert.equal(context.knowledge.length, 5)
  assert.ok(JSON.stringify(context.knowledge).length <= 3200)
  assert.ok(JSON.stringify(context).length <= 10500)
  assert.equal(context.partial, true)
})

test('certified semantics guide agent retrieval by alias, with evidence for the correct type', () => {
  const pattern = { from: 'project', verb: 'integrates with', to: 'project' }
  const definition = {
    status: 'certified',
    description: 'Connects two projects',
    aliases: ['connects to'],
    version: 1,
  }
  const typed = {
    ...claim,
    relation: 'custom',
    pattern,
    definition,
    quote: 'Payment migration integrates with Ledger.',
  }
  const context = evidence(source([typed]), 'Which project does this connect to? What connects to it?')
  assert.deepEqual(context.relationships, [{ from: 0, to: 1, relation: 'custom', pattern }])
  assert.equal(context.knowledge[0].definition.description, definition.description)
  assert.match(traceLinks(source([typed])), /integrates with · Ledger/)
  for (const change of [
    { definition: undefined },
    { definition: { ...definition, status: 'dismissed' } },
    { pattern: { ...pattern, to: 'service' } },
  ]) {
    const hidden = evidence(source([{ ...typed, ...change }]), 'What connects to it?')
    assert.deepEqual(hidden.relationships, [])
    assert.deepEqual(hidden.knowledge, [])
  }
})
