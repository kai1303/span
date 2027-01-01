import test from 'node:test'
import assert from 'node:assert/strict'
import { askAgent } from '../src/shell/agentClient.ts'
import { graphAnswer } from '../src/shell/agentGraphAnswer.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { sampleDevelopment } from '../src/domains/workspace/sampleFlow.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { proof } from './graph-retrieval-fixture.mjs'

const today = '2026-12-29'
const { items } = exampleData(today)
const page = readRoute('#/knowledge').page
const development = sampleDevelopment(items, Date.parse(today + 'T09:40:00'))
const source = { items, today, page, example: true, development }
const shipped =
  'Did Trace payment captures reach production? Trace the pull request, release, deployment and service. Flag missing evidence.'

test('a quick answer requires the implementing commit, release, service and matching successful deployment', () => {
  const context = evidence(source, shipped)
  const reply = graphAnswer(context, shipped)
  for (const value of [
    'payments#101',
    'Payments v2.50.0',
    'Payment gateway',
    'Production',
    'Deployed',
    'Local example graph',
  ])
    assert.ok(reply.includes(value))
  for (const relation of ['implements', 'mergedAs', 'rollsOut', 'deployedTo', 'targetsEnvironment']) {
    const changed = structuredClone(context)
    changed.graphTrace.path = changed.graphTrace.path.filter((s) => s.relation !== relation)
    assert.equal(graphAnswer(changed, shipped), undefined)
  }
  const mismatched = structuredClone(context)
  mismatched.graphTrace.path.find((s) => s.relation === 'deployedTo').from.href = '#/deployments/different'
  assert.equal(graphAnswer(mismatched, shipped), undefined)
  for (const patch of [{ outcome: 'Rolled back' }, { environment: 'Staging' }]) {
    const changed = structuredClone(context)
    Object.assign(
      changed.records.find((r) => r.type === 'deployment'),
      patch,
    )
    assert.equal(graphAnswer(changed, shipped), undefined)
  }
})

test('graph replies recompute owners and respect withdrawn or ambiguous sources', () => {
  const q = 'Who maintains Payment gateway and which department is that team part of?'
  const owner = proof('owner', 'River Team', 'team', 'maintains', 'Payment gateway', 'service', {
    objectId: 'ops-payments',
  })
  const team = proof('team', 'River Team', 'team', 'is part of', 'Engineering', 'department', {
    app: 'googlemeet',
  })
  const ask = (claims) => graphAnswer(evidence({ ...source, claims }, q), q)
  assert.match(ask([owner, team]), /River Team.*Engineering/s)
  assert.match(ask([owner, team]), /Slack · Google Meet/)
  assert.match(ask([owner, { ...team, object: 'Research' }]), /Research/)
  assert.equal(ask([owner, { ...team, approved: false }]), undefined)
  assert.equal(ask([owner, team, { ...owner, id: 'other', subject: 'Other team' }]), undefined)
})

test('answer only the requested direction and preserve the source for each queue connection', () => {
  const claims = [
    proof('p', 'Payment gateway', 'service', 'publishes to', 'Order events', 'queue', {
      subjectId: 'ops-payments',
    }),
    proof('c', 'Ledger', 'service', 'consumes from', 'Order events', 'queue', {
      subjectId: 'ops-ledger',
      app: 'googlemeet',
    }),
  ]
  const ask = (q) => graphAnswer(evidence({ ...source, claims }, q), q)
  const reply = ask('Which services publish to Order events?')
  assert.match(reply, /Payment gateway.*Slack/s)
  assert.doesNotMatch(reply, /Ledger|Google Meet/)
  assert.match(
    ask('Which services publish to and consume from Order events?'),
    /Payment gateway.*Slack.*Ledger.*Google Meet/s,
  )
})

test('only opted-in example graph questions bypass the provider and the local result is labeled', async (t) => {
  globalThis.location = new URL('http://localhost/?example&quickGraph=1#/knowledge')
  t.after(() => {
    delete globalThis.location
  })
  const fetch = t.mock.method(globalThis, 'fetch', async (url) =>
    url.endsWith('/answers')
      ? new Response('{"text":"live"}\n{"done":true}\n', {
          headers: { 'Content-Type': 'application/x-ndjson' },
        })
      : Response.json([]),
  )
  const controller = new AbortController()
  let label
  async function ask(patch = {}, workspace = 'example', agent = 'codex') {
    const stream = askAgent(
      '/api/v1/workspaces/' + workspace,
      source,
      {
        attached: true,
        question: shipped,
        history: [],
        signal: controller.signal,
        onAnswerSource: (v) => (label = v),
        ...patch,
      },
      agent,
    )
    return (await Array.fromAsync(stream)).join('')
  }
  assert.match(await ask(), /Payment gateway/)
  assert.equal(label, 'Span graph')
  assert.equal(fetch.mock.callCount(), 0)
  for (const patch of [
    { attached: false },
    { question: 'Codex: ' + shipped },
    { question: 'Who owns Payment migration and what are the risks?' },
    { toolFiles: [] },
    { mentions: ['#/projects/migrate'] },
  ])
    assert.equal(await ask(patch), 'live')
  assert.equal(await ask({}, 'personal'), 'live')
  assert.equal(await ask({}, 'example', 'claude'), 'live')
  globalThis.location.search = '?quickGraph=0'
  assert.equal(await ask(), 'live')
})
