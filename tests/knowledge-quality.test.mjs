import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { knowledgeQuality } from '../src/domains/workspace/qualityChecks.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'

const today = '2026-12-27'
const row = (kind, id, title, fields = {}) => ({ ...draftItem(kind), id, title, ...fields })
const quote = (id, object, extra = {}) => ({
  id,
  object,
  subject: 'Platform Team',
  approved: true,
  app: 'slack',
  title: 'New release',
  url: '',
  revision: 'one',
  observedAt: new Date(2026, 8, 28, 22).getTime() / 1000,
  relation: 'custom',
  pattern: { from: 'team', verb: 'maintains', to: 'api' },
  definition: { status: 'certified', builtin: 'maintains' },
  quote: 'Platform Team maintains ' + object + '.',
  ...extra,
})
function report(rows = [], claims = [], day = today) {
  return knowledgeQuality(knowledgeMap(rows, claims), claims, day)
}

test('duplicate checks group same-type plural variants without merging or mixing versions', () => {
  const claims = [quote('a', 'Payments API'), quote('b', 'Payment API'), quote('c', 'Payments API v2')]
  const result = report([row('service', 'svc', 'Payment API')], claims)
  assert.equal(result.counts.Duplicates, 1)
  const entries = result.issues.find((f) => f.check === 'Duplicates').entries
  assert.deepEqual(
    entries.map((e) => e.label),
    ['Payment API', 'Payments API'],
  )
  assert.equal(new Set(entries.map((e) => e.id)).size, 2)
  assert.equal(
    report(
      [],
      claims.map((c) => ({ ...c, canonicalObject: 'Payment API' })),
    ).counts.Duplicates,
    0,
  )
})
test('ownership gaps require a current visible link, excluding private and completed work', () => {
  const rows = [
    row('service', 'svc', 'Ledger'),
    row('project', 'ended', 'Closed', { status: 'Completed' }),
    row('person', 'owner', 'Mina'),
    row('project', 'ok', 'Deployment', { owner: 'owner' }),
    row('growth', 'secret', 'Private'),
    row('project', 'hidden', 'Hidden', { sourceId: 'secret' }),
  ]
  const maintains = quote('s', 'Ledger', {
    objectId: 'svc',
    pattern: { from: 'team', verb: 'maintains', to: 'service' },
  })
  assert.equal(report(rows, [maintains]).counts.Ownership, 0)
  for (const extra of [
    { temporalStatus: 'past' },
    { approved: false },
    { conflict: true },
    { app: 'documents', url: '#/documents/hidden' },
  ]) {
    const result = report(rows, [{ ...maintains, ...extra }])
    assert.deepEqual(
      result.issues.filter((i) => i.check === 'Ownership').map((i) => i.title),
      ['Ledger'],
    )
    assert.doesNotMatch(JSON.stringify(result), /Hidden|Private/)
  }
})
test('the newest supporting observation or effective date governs a single age reminder per link', () => {
  const old = quote('a', 'Billing API')
  assert.equal(report([], [old], '2026-12-26').counts.Age, 0)
  const result = report([], [old, { ...old, id: 'more', app: 'googlemeet' }])
  assert.equal(result.counts.Age, 1)
  assert.match(result.issues[0].detail, /90 days/)
  assert.equal(report([], [old, { ...old, id: 'fresh', observedAt: old.observedAt + 86400 }]).counts.Age, 0)
  assert.equal(report([], [{ ...old, validFrom: '2026-12-02' }]).counts.Age, 0)
  assert.equal(report([], [{ ...old, temporalStatus: 'scheduled' }]).counts.Age, 0)
})
test('conflict review groups competing aliases, checks saved ownership and respects visibility', () => {
  const alias = (name, id) =>
    quote(id, 'PayEdge', {
      subject: name,
      approved: false,
      conflict: true,
      pattern: { from: 'api', verb: 'is also known as', to: 'api' },
      definition: { status: 'certified', builtin: 'alsoKnownAs' },
    })
  const rows = [
    row('project', 'p', 'Atlas', { owner: 'leo' }),
    row('person', 'leo', 'Leo'),
    row('person', 'max', 'Max'),
  ]
  const saved = quote('s', 'Max', {
    subject: 'Atlas',
    subjectId: 'p',
    relation: 'ownedBy',
    objectId: 'max',
    pattern: undefined,
    quote: 'Atlas is owned by Max.',
  })
  const claims = [
    alias('Billing API', 'a'),
    alias('Checkout API', 'b'),
    saved,
    { ...alias('Hidden API', 'c'), app: 'documents', url: '#/documents/missing' },
  ]
  const result = report(rows, claims)
  assert.equal(result.counts.Conflicts, 2)
  assert.deepEqual(
    result.issues[0].claims.map((c) => c.id),
    ['a', 'b'],
  )
  assert.doesNotMatch(JSON.stringify(result), /Hidden API/)
  assert.match(result.issues[1].detail, /saved record/)
  assert.equal(report(rows, [{ ...saved, temporalStatus: 'past' }]).counts.Conflicts, 0)
})
test('agent sees counts on Quality without receiving proposals, quotes or hidden records', () => {
  const page = readRoute('#/knowledge').page
  const claims = [quote('r', 'Billing API'), quote('q', 'Secret API', { approved: false, conflict: true })]
  const view = { page: 'knowledge', layout: 'Quality', summary: report([], claims).counts, rows: [] }
  const ctx = evidence({ page, today, items: [], view, claims }, 'Which team maintains Billing API?')
  assert.equal(ctx.summary.Conflicts, 1)
  assert.deepEqual(ctx.knowledge, [])
  assert.equal(ctx.graphTrace, undefined)
  assert.doesNotMatch(JSON.stringify(ctx), /Secret API|Billing API|Platform Team/)
})
