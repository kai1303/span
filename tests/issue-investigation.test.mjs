import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { agentSuggestions } from '../src/shell/agentSuggestions.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { sampleDevelopment } from '../src/domains/workspace/sampleFlow.ts'
import { topology } from '../src/domains/operations/infrastructure.ts'
import { proof } from './graph-retrieval-fixture.mjs'

const today = '2026-12-28'
const now = Date.parse(today + 'T09:40')
const row = (kind, id, extra = {}) => ({ ...draftItem(kind), id, title: id, ...extra })
const issue = row('issue', 'callback', {
  title: 'Duplicate payment callbacks',
  body: 'Two receipts',
  sourceId: 'timeout',
})
const service = row('service', 'checkout', { service: { teamName: 'Shop', dependencies: ['ledger'] } })
const db = row('service', 'ledger', { service: { teamName: 'Core' } })
const incident = row('incident', 'timeout', {
  incident: { serviceId: 'checkout', environment: 'Production', at: now - 5000 },
})
const items = [issue, incident, service, db]
const monitoring = topology(
  items,
  {
    status: 'ready',
    at: now,
    namespace: 'shop',
    environment: 'Production',
    services: [
      { name: 'checkout', id: 'checkout' },
      { name: 'ledger', id: 'ledger' },
    ],
    missing: [],
    observations: [
      { service: 'ledger', kind: 'alert', unhealthy: true, source: 'Loki', text: 'Pool exhaustion' },
    ],
  },
  undefined,
  now,
)
function source(item = issue, rows = items) {
  return {
    ...readRoute('#/tasks/' + item.id),
    item,
    items: rows,
    today,
    role: 'em',
    monitoring,
    observationTime: now,
  }
}
const query = { question: 'Investigate this issue', attached: true, history: [] }
function ask(input, overrides = {}) {
  const body = requestBody(input, { ...query, ...overrides }, 'codex')
  assert.ok(JSON.stringify(body.context).length <= 10500)
  return body.context
}

test('issue actions prepare a bound investigation and reject detached or mismatched drafts', () => {
  const s = source()
  const action = agentSuggestions(s).find((a) => a.label === 'Investigate with AI')
  assert.ok(action)
  assert.doesNotMatch(action.prompt, /Two receipts/)
  const q = { ...query, question: action.prompt, spanMcp: true }
  const body = requestBody(s, q, 'codex')
  assert.match(body.question, /hypothes/i)
  assert.match(body.question, /span_search/)
  assert.match(body.question, /regression/i)
  assert.throws(() => requestBody(s, { ...q, attached: false }, 'codex'), /attach/i)
  assert.throws(() => requestBody(source(row('issue', 'callback-2')), q, 'codex'), /issue/i)
  assert.equal(ask(s, { question: 'Check for blockers' }).graphTrace?.issueInvestigation, undefined)
})
test('linked incidents use upstream evidence, source checks and the correct environment', () => {
  const s = source()
  const c = ask(s)
  const report = c.graphTrace?.issueInvestigation
  assert.ok(report)
  assert.equal(c.currentRecord.description, 'Two receipts')
  assert.ok(c.graphTrace.path.some((p) => p.relation === 'sourcedFrom' && p.to.title === 'timeout'))
  assert.match(JSON.stringify(report), /Pool exhaustion/)
  assert.match(JSON.stringify(report), /Loki/)
  assert.match(JSON.stringify(report), /ledger/)
  assert.match(JSON.stringify(report), /five-minute/)
  for (const patch of [
    { role: 'ic' },
    { observationTime: now + 180001 },
    { monitoring: { ...monitoring, environment: 'Staging' } },
    {
      items: [issue, service, db, { ...incident, incident: { ...incident.incident, resolvedAt: now - 10 } }],
    },
  ]) {
    assert.doesNotMatch(JSON.stringify(ask({ ...s, ...patch })), /Pool exhaustion/)
  }
})
test('only approved links trigger service checks, historical title matches stay distinct and private descendants stay out', () => {
  const task = { ...issue, sourceId: undefined, projectId: 'roadmap' }
  const rows = [
    task,
    service,
    db,
    row('project', 'roadmap'),
    row('growth', 'private'),
    row('issue', 'old', { status: 'Completed', title: 'Duplicate payment retries', body: 'excluded notes' }),
    row('issue', 'secret', { sourceId: 'private', status: 'Completed', title: 'Duplicate payment secret' }),
    row('service', 'other', { projectId: 'roadmap', service: { teamName: 'Shop' } }),
  ]
  const link = proof('a', task.title, 'issue', 'depends on', 'checkout', 'service', {
    relation: 'dependsOn',
    subjectId: task.id,
    objectId: service.id,
  })
  const s = source(task, rows)
  const c = ask({ ...s, claims: [link] })
  assert.equal(c.knowledge[0]?.quote, link.quote)
  assert.match(JSON.stringify(c.graphTrace.issueInvestigation), /Pool exhaustion/)
  assert.ok(c.records.some((r) => r.title === 'Duplicate payment retries'))
  assert.doesNotMatch(JSON.stringify(c), /secret|excluded notes|other/)
  const empty = ask({ ...s, claims: [{ ...link, approved: false }] })
  assert.equal(empty.graphTrace.issueInvestigation.operations.length, 0)
  assert.doesNotMatch(JSON.stringify(empty), /Pool exhaustion/)
})
test('development evidence follows a linked pull into a deployment and stays bounded', () => {
  const { items } = exampleData(today)
  const task = row('issue', 'investigate-pr', {
    labels: ['span-example/payments#101'],
    body: 'X'.repeat(2800),
  })
  const c = ask({
    ...source(task, [...items, task]),
    monitoring: undefined,
    development: sampleDevelopment(items, now),
    example: true,
  })
  assert.ok(c.graphTrace.path.some((p) => p.relation === 'addressesTask'))
  assert.ok(c.graphTrace.path.some((p) => p.relation === 'rollsOut'))
  assert.equal(c.graphTrace.example, true)
  assert.ok(c.graphTrace.issueInvestigation.operations.length)
  assert.equal(c.currentRecord.description, task.body)
})

test('follows directed blockers to their service, without crossing a shared project or reverse dependency', () => {
  const task = { ...issue, sourceId: undefined }
  const risk = row('risk', 'dependency', { category: 'Dependency', sourceId: service.id })
  const block = proof('block', task.title, 'issue', 'blocked by', 'dependency', 'risk', {
    relation: 'blockedBy',
    subjectId: task.id,
    objectId: risk.id,
  })
  const s = source(task, [task, risk, service, db])
  const c = ask({ ...s, claims: [block] })
  assert.ok(
    c.graphTrace.path.some((step) => step.from.title === 'dependency' && step.to.title === 'checkout'),
  )
  assert.match(JSON.stringify(c.graphTrace.issueInvestigation), /Pool exhaustion/)
  const reversed = ask({ ...s, claims: [{ ...block, subjectId: risk.id, objectId: task.id }] })
  assert.equal(reversed.graphTrace.issueInvestigation.operations.length, 0)
})

test('private cases cannot start an investigation or expose a draft action', () => {
  const task = { ...issue, sourceId: 'private' }
  const s = source(task, [task, row('growth', 'private')])
  assert.throws(() => ask(s), /unavailable/)
  assert.ok(!agentSuggestions(s).some((a) => a.label === 'Investigate with AI'))
})

test('large current records preserve the symptom description and flag partial coverage', () => {
  const task = {
    ...issue,
    body: 'Two receipts. ' + 'X'.repeat(3000),
    comments: Array(4).fill({ body: 'A'.repeat(320) }),
    labels: Array(8).fill('B'.repeat(50)),
    title: 'Duplicate payment callbacks '.repeat(10),
  }
  const rows = Array.from({ length: 20 }, (_, i) =>
    row('issue', 'other-' + i, {
      sourceId: task.id,
      title: 'Duplicate payment callbacks '.repeat(7),
      status: 'Completed',
    }),
  )
  const c = ask(source(task, [task, incident, service, db, ...rows]))
  assert.match(c.currentRecord.description, /Two receipts/)
  assert.equal(c.partial, true)
})

test('an explicit service mention can scope an unlinked investigation without inventing a graph relationship', () => {
  const task = { ...issue, sourceId: undefined }
  const s = source(task, [task, service, db])
  const investigation = ask(s, { mentions: ['#/services/checkout'] }).graphTrace
  assert.equal(investigation.path.length, 0)
  assert.equal(investigation.issueInvestigation.operations[0]?.basis, 'Mention')
  assert.match(JSON.stringify(investigation), /Pool exhaustion/)
  assert.equal(
    ask(s, { mentions: ['#/services/deleted'] }).graphTrace.issueInvestigation.operations.length,
    0,
  )
})

test('heavy evidence keeps the issue description and recorded causes scoped to the original incident', () => {
  const deployment = row('deployment', 'release', {
    deployment: { serviceId: 'checkout', environment: 'Production', at: now - 10000, outcome: 'Deployed' },
  })
  const saved = { ...incident, incident: { ...incident.incident, causedBy: 'release' } }
  const task = {
    ...issue,
    title: 'Duplicate payment callbacks '.repeat(10),
    body: 'Duplicate receipts. ' + '\n'.repeat(3000),
    comments: Array(4).fill({ body: 'A'.repeat(320) }),
    labels: Array(8).fill('B'.repeat(50)),
    nextStep: 'C'.repeat(350),
  }
  const attached = Array.from({ length: 30 }, (_, i) =>
    row('issue', 'related-task-' + i, {
      sourceId: task.id,
      title: 'Duplicate payment callbacks '.repeat(7),
      status: 'Completed',
    }),
  )
  const live = {
    ...monitoring,
    observations: Array.from({ length: 3 }, () => ({
      service: 'checkout',
      kind: 'alert',
      unhealthy: true,
      source: 'Loki',
      text: 'D'.repeat(120),
    })),
  }
  const c = ask({ ...source(task, [task, service, db, saved, deployment, ...attached]), monitoring: live })
  assert.equal(c.graphTrace.issueInvestigation.operations[0].incidents[0].recordedDeploymentCause, 'release')
  assert.match(c.currentRecord.description, /Duplicate receipts/)
})

test('investigation budgets lookups, keeps signals on the observed service and ignores stale chat conclusions', () => {
  const body = requestBody(
    source(),
    { ...query, spanMcp: true, history: [{ question: 'Previous case', answer: 'Old suspect' }] },
    'codex',
  )
  assert.match(body.question, /five.*calls/i)
  assert.match(body.question, /search first/i)
  assert.match(body.question, /related=false/)
  assert.deepEqual(body.history, [])
  const signal = body.context.graphTrace.issueInvestigation.operations[0].signals[0]
  assert.equal(signal.service, 'ledger')
  assert.equal(signal.href, '#/services/ledger')
})

async function runReport(t, events) {
  const { askAgent } = await import('../src/shell/agentClient.ts')
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(events.map((e) => JSON.stringify(e) + '\n').join(''), {
        headers: { 'content-type': 'application/x-ndjson' },
      }),
  )
  const received = []
  let text = ''
  for await (const chunk of askAgent(
    '/api/v1/workspaces/example',
    source(),
    { ...query, spanMcp: true, signal: new AbortController().signal, onResponse: (r) => received.push(r) },
    'codex',
  ))
    text += chunk
  return { text, received }
}
const lookup = {
  tool: {
    name: 'span_get_record',
    status: 'completed',
    arguments: '',
    id: 'span-2',
    outcome: 'success',
    result: 'Record retrieved',
  },
  investigationReferences: [{ title: 'Recovery guide', href: '#/documents/guide' }],
}
test('only the current investigation may cite its own graph and retrieved records', async (t) => {
  const { text } = await runReport(t, [
    lookup,
    {
      text: '## Findings\n[Recovery guide](#/documents/guide) and [timeout](#/incidents/timeout). [Bogus](#/documents/other) and [Fake](#/documents/guide).',
    },
    { done: true },
  ])
  assert.match(text, /\[Recovery guide\]\(#\/documents\/guide\)/)
  assert.match(text, /\[timeout\]\(#\/incidents\/timeout\)/)
  assert.doesNotMatch(text, /documents\/other|\[Fake\]\(/)
  assert.match(text, /2 unverified/i)
  assert.match(text, /Evidence paths/)
  assert.match(text, /ledger.*Loki.*Pool exhaustion/i)
})
test('budget exhaustion returns a useful local report and preserves validated partial text', async (t) => {
  const { text } = await runReport(t, [
    { text: 'Initial findings.' },
    { error: 'Span MCP reached its ten-call limit. Narrow the question.' },
  ])
  assert.match(text, /Partial investigation/)
  assert.match(text, /Initial findings/)
  assert.match(text, /timeout.*affects.*checkout/)
  assert.match(text, /Pool exhaustion/)
  assert.match(text, /five-minute/)
})
test('verified Knowledge links survive, external guesses and additional parameters do not', async (t) => {
  const href = '#/knowledge?node=repo%3Aone%20two'
  const { text } = await runReport(t, [
    { ...lookup, investigationReferences: [{ title: 'Change', href }] },
    { text: 'See [Change](' + href + '); [Change](' + href + '&tab=other) or [More](https://example.org).' },
    { done: true },
  ])
  assert.ok(text.includes('[Change](' + href + ');'))
  assert.doesNotMatch(text, /tab=other|example.org/)
  assert.match(text, /2 unverified/)
  assert.match(text, /checkout.*depends on.*ledger/i)
})
test('a failed lookup cannot authorize a link and a timeout does not erase the graph', async (t) => {
  const { text } = await runReport(t, [
    { ...lookup, tool: { ...lookup.tool, outcome: 'failed' } },
    { text: '[Recovery guide](#/documents/guide)' },
    { error: 'The selected agent timed out. Please try again.' },
  ])
  assert.match(text, /Partial investigation/)
  assert.doesNotMatch(text, /documents\/guide/)
})
test('user cancellation and configuration errors are not presented as findings', async (t) => {
  await assert.rejects(runReport(t, [{ error: 'Connect an agent.' }]), /Connect an agent/)
})
test('cancellation takes precedence over an investigation timeout', async (t) => {
  const { askAgent } = await import('../src/shell/agentClient.ts')
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async () => {
    controller.abort()
    return new Response('{"error":"The selected agent timed out. Please try again."}\n')
  })
  const stream = askAgent(
    '/api/v1/workspaces/example',
    source(),
    { ...query, signal: controller.signal },
    'codex',
  )
  await assert.rejects(stream.next(), { name: 'AbortError' })
})
