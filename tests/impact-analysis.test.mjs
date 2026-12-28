import assert from 'node:assert/strict'
import test from 'node:test'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { impactSummary } from '../src/domains/workspace/home/impactAnalysis.ts'
import { recoveryOptions } from '../src/domains/workspace/recovery.ts'
import { verifyRecommendation } from '../src/domains/workspace/verifyRecommendation.ts'
import { recommend } from '../src/domains/workspace/recommendations.ts'
import { operation } from '../src/domains/workspace/recommendationActions.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'

const today = '2026-12-27'
const signals = (items, claims = []) => dailyBriefing(items, today, claims, []).flatMap((g) => g.items)
const risk = (items, claims = []) => signals(items, claims).find((s) => s.id === 'Risk:r')
const items = [
  item('person', 'jen', 'Jen'),
  item('project', 'p', 'Checkout', { owner: 'jen' }),
  item('project', 'up', 'Ledger', { target: '2027-01-04', health: 'Off track' }),
  item('risk', 'r', 'Waiting for ledger', {
    health: 'Critical',
    category: 'Dependency',
    sourceId: 'up',
    projectId: 'p',
  }),
  item('commitment', 'c', 'Launch', { projectId: 'p', target: '2026-12-30' }),
  item('issue', 'finished', 'Old', { projectId: 'p', status: 'Completed' }),
  item('growth', 'priv', 'Secret'),
  item('issue', 'hidden', 'Secret', { sourceId: 'priv', projectId: 'p' }),
]
const dep = (subjectId, objectId, extra = {}) =>
  proof(subjectId + objectId, subjectId, 'project', 'depends on', objectId, 'project', {
    relation: 'dependsOn',
    pattern: undefined,
    subjectId,
    objectId,
    ...extra,
  })
test('traces a saved upstream risk to open commitments, and offers only guarded changes', () => {
  const s = risk(items)
  assert.deepEqual(
    s.impact.roots.map((p) => p.id),
    ['up'],
  )
  assert.deepEqual(
    s.impact.affected.map((p) => p.id),
    ['c', 'p'],
  )
  assert.equal(impactSummary(s.impact), '2 at risk · 1 owner')
  const c = signals(items).find((s) => s.id === 'Commitment:c')
  assert.deepEqual(c.impact.roots[0].ids, ['up', 'r', 'p', 'c'])
  const choices = recoveryOptions(s, items, today)
  const plan = choices.find((r) => r.recovery.plan.kind === 'date').recovery.plan
  assert.equal(plan.row.id, 'c')
  assert.equal(plan.target, '2027-01-05')
  const apply = (day) => operation(plan, { day }, items, new Date(today + 'T12:00'), 'key')
  assert.throws(() => apply('2027-01-01'), /after the upstream/)
  assert.deepEqual(apply(plan.target).patch, { target: '2027-01-05' })
  assert.ok(choices.some((r) => r.recovery.label === 'Assign owner · Launch'))
  assert.equal(plan.row.target, '2026-12-30')
  assert.equal(risk(items.map((r) => (r.id === 'up' ? { ...r, status: 'Completed' } : r))), undefined)
})
test('incident requires explicit, compatible deployment evidence and traces service consumers once', () => {
  const incident = { at: 10, serviceId: 'a', causedBy: 'd', environment: 'Production', severity: 'SEV1' }
  const deployment = { at: 9, serviceId: 'a', environment: 'Production', outcome: 'Deployed' }
  const service = (id, dependencies) => item('service', id, id, { service: { dependencies } })
  const find = (patch = {}, change = {}) =>
    risk([
      service('a', []),
      service('b', ['a']),
      service('c', ['b', 'a']),
      service('z', ['c']),
      item('deployment', 'd', 'Release 27', {
        deployment: { ...deployment, ...change },
        status: 'Completed',
      }),
      item('incident', 'r', 'Errors', { incident: { ...incident, ...patch } }),
    ])
  const s = find()
  assert.deepEqual(s.impact.roots[0].ids, ['d', 'r'])
  assert.match(recommend(s, today, []).steps, /Release 27/)
  assert.deepEqual(
    s.impact.affected.map((p) => p.id),
    ['a', 'b', 'c', 'z'],
  )
  assert.deepEqual(s.impact.affected.at(-1).ids, ['r', 'a', 'c', 'z'])
  for (const change of [
    { serviceId: 'b' },
    { at: 13 },
    { environment: 'Staging' },
    { outcome: 'Pipeline failed' },
  ])
    assert.equal(find({}, change).impact.roots.length, 0)
  assert.equal(find({ causedBy: undefined }).impact.roots.length, 0)
  assert.equal(find({ resolvedAt: 11 }), undefined)
  assert.equal(find({ environment: 'Staging' }), undefined)
})
test('current approved edges only, with visible endpoints and live source documents', () => {
  const list = [...items, item('project', 'q', 'Store'), item('document', 'doc', 'Plan')]
  for (const extra of [
    { approved: false },
    { conflict: true },
    { temporalStatus: 'past' },
    { temporalStatus: 'scheduled' },
    { validUntil: today },
    { validFrom: '2027-01-01' },
    { superseded: true },
    { app: 'documents', url: '#/documents/deleted' },
  ]) {
    assert.ok(!risk(list, [dep('q', 'p', extra)]).impact.affected.some((p) => p.id === 'q'))
  }
  const live = dep('q', 'p', { app: 'documents', url: '#/documents/doc' })
  const s = risk(list, [live, dep('hidden', 'p')])
  assert.deepEqual(s.impact.evidence, [live])
  assert.deepEqual(s.impact.affected.find((p) => p.id === 'q').ids, ['r', 'p', 'q'])
  assert.doesNotMatch(JSON.stringify(s), /Secret|hidden/)
  const blocked = dep('q', undefined, { relation: 'blockedBy', object: 'Vendor', objectId: undefined })
  assert.equal(signals(list, [blocked]).find((s) => s.context === 'Blocked').impact.reported, 'Vendor')
})
test('cycles and truncation are explicit and never produce circular date advice', () => {
  const list = [...items, ...Array.from({ length: 12 }, (_, i) => item('project', 'p' + i, 'Project ' + i))]
  const links = Array.from({ length: 12 }, (_, i) => dep('p' + i, i ? 'p' + (i - 1) : 'p'))
  const s = risk(list, [...links, dep('p', 'p1')])
  assert.ok(s.impact.cycle && s.impact.limited)
  assert.ok(s.impact.affected.every((p) => new Set(p.ids).size === p.ids.length && p.ids.length <= 9))
  assert.ok(!recoveryOptions(s, list, today).some((r) => r.recovery.plan.kind === 'date'))
})
test('date conflict enters briefing early and withdrawal cancels the preview', async (t) => {
  const list = [
    item('commitment', 'c', 'Launch', { target: '2027-02-02' }),
    item('project', 'u', 'Release', { target: '2027-02-05' }),
  ]
  let claims = [dep('c', 'u', { app: 'googlemeet' })]
  const s = signals(list, claims)[0]
  assert.match(s.impact.roots[0].reason, /after/)
  const [choice] = recoveryOptions(s, list, today)
  assert.equal(choice.recovery.plan.target, '2027-02-06')
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(url.endsWith('/timeline') ? claims : []))
  const check = () => verifyRecommendation('/personal', choice, list, today, new AbortController().signal)
  assert.equal((await check()).current.id, choice.id)
  claims = []
  await assert.rejects(check, /evidence changed/)
})
test('briefing agent receives bounded causal evidence and approval requirement', () => {
  const ctx = evidence(
    { page: readRoute('#/home').page, role: 'em', items, today, briefing: { changes: [], missing: [] } },
    'Explain my daily briefing',
  )
  const highlight = ctx.summary.dailyBriefing[0]
  assert.equal(highlight.requiresApproval, true)
  assert.equal(highlight.analysis.possibleCauses[0].title, 'Ledger')
  assert.equal(highlight.analysis.downstream[0].title, 'Launch')
  assert.match(highlight.analysis.recovery.join(' '), /2027-01-05/)
  assert.doesNotMatch(JSON.stringify(ctx), /Secret/)
})
test('certified API exposure crosses aliases and sources without connecting mentions or owners', () => {
  const records = [
    item('incident', 'r', 'Errors', {
      incident: { at: 10, environment: 'Production', serviceId: 'a', severity: 'SEV2' },
    }),
    item('service', 'a', 'Payment gateway'),
    item('service', 'b', 'Checkout'),
    item('person', 'c', 'Ava'),
  ]
  const exposed = proof('exposed', 'Payment gateway', 'service', 'exposes', 'Billing API', 'api', {
    subjectId: 'a',
  })
  const consumer = proof('calls', 'Checkout', 'service', 'calls', 'Bill', 'api', {
    subjectId: 'b',
    canonicalObject: 'Billing API',
    app: 'googlemeet',
  })
  const maintains = proof('owns', 'Ava', 'person', 'maintains', 'Billing API', 'api', { subjectId: 'c' })
  const mention = proof('mention', 'Billing API', 'api', 'was mentioned in', 'Checkout chat', 'channel')
  const s = risk(records, [exposed, consumer, maintains, mention])
  assert.deepEqual(
    s.impact.affected.map((p) => p.title),
    ['Payment gateway', 'Billing API', 'Checkout'],
  )
  assert.deepEqual(s.impact.evidence, [exposed, consumer])
  assert.deepEqual(
    risk(records, [exposed, { ...consumer, definition: { status: 'pending' } }]).impact.affected.map(
      (p) => p.kind,
    ),
    ['service', 'api'],
  )
})

test('cycle between sibling branches suppresses date suggestions and indicates ambiguity', () => {
  const list = [...items, item('project', 'left', 'Left'), item('project', 'right', 'Right')]
  const s = risk(list, [dep('left', 'p'), dep('right', 'p'), dep('left', 'right'), dep('right', 'left')])
  assert.equal(s.impact.cycle, true)
  assert.ok(!recoveryOptions(s, list, today).some((r) => r.recovery.plan.kind === 'date'))
})

test('a late commitment uses the traced prerequisite date in its primary recommendation too', () => {
  const list = items.map((r) => (r.id === 'c' ? { ...r, target: '2026-12-25' } : r))
  const finding = signals(list).find((s) => s.id === 'Commitment:c')
  const plan = recommend(finding, today, list)
  assert.equal(plan.target, '2027-01-05')
  assert.equal(plan.minimum, plan.target)
  assert.ok(
    !recoveryOptions(finding, list, today).some(
      (s) => s.recovery.plan.kind === 'date' && s.records[0].id === 'c',
    ),
  )
})
