import assert from 'node:assert/strict'
import test from 'node:test'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { askAgent } from '../src/shell/agentClient.ts'
const today = '2026-12-27'
const claim = (id, relation, subject, object, extra = {}) =>
  proof(id, subject, 'person', relation, object, 'decision', { relation, pattern: undefined, ...extra })
const report = (items = [], claims = [], history = [], day = today) =>
  Object.fromEntries(dailyBriefing(items, day, claims, history).map((g) => [g.category, g.items]))
const owners = [item('person', 'a', 'Maya'), item('person', 'b', 'Leo')]
const project = item('project', 'p', 'Checkout', { owner: 'b' })
const change = { id: 'p', before: 'a', after: 'b', at: new Date(2026, 11, 21, 23, 59).getTime() }
const pair = [
  claim('old', 'ownedBy', 'Checkout', 'Maya', {
    subjectId: 'p',
    objectId: 'a',
    validUntil: today,
    temporalStatus: 'past',
  }),
  claim('new', 'ownedBy', 'Checkout', 'Leo', {
    subjectId: 'p',
    objectId: 'b',
    validFrom: today,
    temporalStatus: 'current',
  }),
]
test('briefing compares adjacent confirmed owners and deduplicates a saved handoff', () => {
  const items = [project, ...owners]
  assert.equal(report(items, pair, [change]).Ownership[0].claims.length, 0)
  const results = report(items, pair, [{ ...change, at: new Date(2026, 11, 27, 9).getTime() }]).Ownership
  assert.equal(results.length, 1)
  assert.equal(results[0].context, 'Maya → Leo')
  assert.equal(results[0].claims.length, 2)
  assert.equal(report(items, pair).Ownership.length, 1)
  assert.equal(report(items, [pair[1]]).Ownership.length, 0)
  assert.equal(report(items, [pair[0], { ...pair[1], temporalStatus: 'scheduled' }]).Ownership.length, 0)
  assert.equal(report([{ ...project, owner: 'a' }, ...owners], pair, [change]).Ownership.length, 0)
  assert.equal(report(items, [], [change], '2026-12-28').Ownership.length, 0)
  assert.equal(report(items, [], [{ ...change, after: 'a' }]).Ownership.length, 0)
})
test('active risks use severity, linked blockers and privacy rules, excluding completed dependencies', () => {
  const risk = item('risk', 'r', 'Late approval', { projectId: 'p', health: 'Critical' })
  const rows = [
    project,
    risk,
    item('risk', 'd', 'Resolved', { category: 'Dependency', sourceId: 'up' }),
    item('project', 'up', 'Done', { status: 'Completed' }),
    item('growth', 'g', 'Secret'),
    item('issue', 'i', 'Secret', { sourceId: 'g' }),
    item('risk', 'h', 'Secret', { sourceId: 'i' }),
  ]
  const blocked = claim('1', 'blockedBy', 'Checkout', 'Late approval', { subjectId: 'p', objectId: 'r' })
  const results = report(rows, [
    blocked,
    claim('2', 'blockedBy', 'Orders', 'Support'),
    { ...blocked, id: '3', objectId: 'h', object: 'Secret' },
  ]).Risk
  assert.equal(results.length, 2)
  assert.deepEqual(results[0].claims, [blocked])
  assert.doesNotMatch(JSON.stringify(results), /Secret|Resolved/)
  assert.equal(report([{ ...risk, status: 'Completed' }, project], [blocked]).Risk.length, 0)
})
test('only open commitments with a saved deadline or an explicit unambiguous due date enter the window', () => {
  const due = (id, target, status = 'In Progress') => item('commitment', id, id, { target, status })
  const rows = [
    due('overdue', '2026-12-26'),
    due('now', today),
    due('last', '2027-01-03'),
    due('later', '2027-01-04'),
    due('closed', today, 'Completed'),
    due('undated', ''),
  ]
  const promised = claim('yes', 'committedTo', 'Maya', 'Cutover', {
    quote: 'Maya committed to Cutover by 2027-01-02.',
  })
  const claims = [
    promised,
    ...['by Friday', 'by 2026-12-32', 'starting 2026-12-28', 'by 2026-12-30 or 2026-12-31'].map(
      (quote, i) => ({ ...promised, id: String(i), object: 'wrong', quote }),
    ),
    { ...promised, id: 'closed', objectId: 'closed' },
  ]
  assert.deepEqual(
    report(rows, claims).Commitment.map((c) => c.title),
    ['overdue', 'now', 'Cutover', 'last'],
  )
  assert.equal(report(rows, claims, [], '2026-12-28').Commitment.at(-1).title, 'later')
})
const decided = (id, object, extra = {}) => claim(id, 'decided', 'Payments Team', object, extra)
const choices = [decided('1', 'Enable retries'), decided('2', 'Disable retries')]
test('opposing outcomes must concern one action and scope, and remain review suggestions', () => {
  assert.match(report([], choices).Decision[0].detail, /Possible conflict/)
  for (const override of [
    { relation: 'proposed' },
    { approved: false },
    { conflict: true },
    { temporalStatus: 'past' },
    { subject: 'Search Team' },
    { object: 'Disable search' },
    { app: 'documents', url: '#/documents/missing' },
  ]) {
    assert.deepEqual(report([], [choices[0], { ...choices[1], ...override }]).Decision, [])
  }
  const choicesByProject = ['Enable retries', 'Disable retries'].map((rationale, i) =>
    item('decision', 'd' + i, 'Retry policy', { rationale, status: 'Completed', projectId: 'p' }),
  )
  assert.equal(report(choicesByProject).Decision.length, 1)
  const link = (verb) =>
    proof(verb, 'Policy A', 'decision', verb, 'Policy B', 'decision', { subjectId: 'd0', objectId: 'd1' })
  assert.equal(report(choicesByProject, [link('contradicts')]).Decision.length, 1)
  assert.equal(report(choicesByProject, [link('contradicts'), link('supersedes')]).Decision.length, 0)
  assert.equal(report(choicesByProject.map((r) => ({ ...r, status: 'In Progress' }))).Decision.length, 0)
})
test('attached Home briefing requests fetch fresh graph and assignment evidence, and detached chat fetches neither', async (t) => {
  const requests = []
  const endpoint = '/api/v1/workspaces/personal'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push([url, options.body && JSON.parse(options.body)])
    if (url.endsWith('/answers'))
      return new Response('{"text":"ok"}\n{"done":true}\n', {
        headers: { 'content-type': 'application/x-ndjson' },
      })
    return Response.json(
      url.endsWith('timeline')
        ? [...pair, ...choices]
        : [{ ...change, at: new Date(2026, 11, 27, 9).getTime() }],
    )
  })
  const source = { page: readRoute('#/home').page, items: [project, ...owners], today }
  async function ask(attached) {
    const query = {
      question: 'Explain my daily briefing',
      attached,
      history: [],
      signal: new AbortController().signal,
    }
    for await (const _ of askAgent(endpoint, source, query)) {
    }
  }
  await ask(true)
  const ctx = requests.at(-1)[1].context
  assert.deepEqual(ctx.summary.counts, { Risk: 0, Ownership: 1, Decision: 1, Commitment: 0 })
  assert.equal(ctx.knowledge.length, 4)
  assert.equal(ctx.summary.dailyBriefing[0].context, 'Maya → Leo')
  assert.match(ctx.summary.dailyBriefing[0].suggestedAction, /handoff.*Maya → Leo/)
  source.page = readRoute('#/inbox/%40briefing').page
  source.view = { page: 'inbox', layout: 'Daily briefing', rows: [] }
  source.items.push(item('issue', 'unrelated', 'Unrelated inbox task', { target: today }))
  await ask(true)
  const inbox = requests.at(-1)[1].context
  assert.deepEqual(inbox.summary, ctx.summary)
  assert.equal(inbox.knowledge.length, 4)
  assert.doesNotMatch(JSON.stringify(inbox), /Unrelated inbox task/)
  requests.length = 0
  await ask(false)
  assert.equal(requests.length, 1)
  assert.equal(requests[0][1].context, undefined)
})
test('dependencies surface only with upstream evidence of risk', () => {
  const upstream = item('project', 'up', 'Settlement')
  const dependency = claim('dep', 'dependsOn', 'Checkout', 'Settlement', { subjectId: 'p', objectId: 'up' })
  assert.equal(report([project, upstream], [dependency]).Risk.length, 0)
  const downstream = report([project, { ...upstream, health: 'Off track' }], [dependency]).Risk.find(
    (s) => s.context === 'Upstream risk',
  )
  assert.equal(downstream.title, 'Checkout depends on Settlement')
  assert.deepEqual(downstream.claims, [dependency])
})
