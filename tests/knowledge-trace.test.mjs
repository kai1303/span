import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { draftItem, kinds } from '../src/workspace.ts'
import { knowledgeMap, mapWindow } from '../src/domains/workspace/knowledgeMap.ts'
import { traceGraph } from '../src/domains/workspace/knowledgeTrace.ts'
import { hiringBrief } from '../src/domains/hiring/hiringBrief.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { recordMentions, resolveMentions } from '../src/shell/agentEntities.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { evidence } from '../src/shell/agentEvidence.ts'

const row = (kind, id, fields = {}) => ({ ...draftItem(kind), id, title: id, ...fields })
const today = '2026-12-27'
const source = (items, key = 'knowledge') => {
  const { page, id } = readRoute('#/' + key)
  return { items, page, id, item: items.find((r) => r.id === id), today, role: 'em' }
}

test('paths retain assertion direction, can exclude people, and do not treat shared evidence as a shortcut', () => {
  const items = [
    row('person', 'owner'),
    row('service', 'api', { owner: 'owner' }),
    row('service', 'worker', { owner: 'owner' }),
    row('document', 'note'),
  ]
  const claim = {
    app: 'documents',
    id: 'proof',
    url: '#/documents/note',
    approved: true,
    subjectId: 'api',
    objectId: 'owner',
    relation: 'ownedBy',
    subject: 'API',
    object: 'Owner',
    title: 'Source',
  }
  const graph = knowledgeMap(items, [claim])
  const trace = { mode: 'Path', from: 'api', to: 'worker', people: true }
  const path = traceGraph(graph, trace)
  assert.deepEqual(
    path.steps.map((s) => s.label),
    ['Owner', 'Owns'],
  )
  assert.deepEqual(
    path.steps.map((s) => s.link.from),
    ['api', 'worker'],
  )
  assert.equal(path.steps[0].link.evidence[0], claim)
  assert.equal(traceGraph(graph, { ...trace, people: false }).steps.length, 0)
  assert.equal(traceGraph(graph, { ...trace, to: 'note' }).steps.length, 0)
  assert.equal(traceGraph(graph, { ...trace, to: 'evidence:proof' }).to, undefined)
  const input = { ...source(items), claims: [claim], view: { trace } }
  assert.deepEqual(
    evidence(input, 'Explain').knowledge.map((k) => k.title),
    ['Source'],
  )
  assert.deepEqual(evidence({ ...input, claims: [{ ...claim, approved: false }] }, 'Explain').knowledge, [])
})

test('impact follows only downstream dependencies, terminates on cycles, and ignores pending blockers', () => {
  const service = (id, ...dependencies) => row('service', id, { service: { dependencies } })
  const items = [
    service('a', 'c'),
    service('b', 'a'),
    service('c', 'b'),
    service('upstream'),
    row('issue', 'release'),
    row('issue', 'pending'),
    row('deployment', 'event', { deployment: { serviceId: 'a' } }),
  ]
  const block = {
    app: 'slack',
    id: 'proof',
    approved: true,
    subjectId: 'release',
    objectId: 'b',
    relation: 'blockedBy',
    subject: 'Release',
    object: 'B',
  }
  const graph = knowledgeMap(items, [block, { ...block, id: 'other', subjectId: 'pending', approved: false }])
  const result = traceGraph(graph, { mode: 'Impact', from: 'a', people: false })
  assert.deepEqual([...result.reached.keys()], ['b', 'c', 'release'])
  assert.deepEqual(
    traceGraph(graph, { mode: 'Impact', from: 'a', to: 'release' }).steps.map((s) => [s.depth, s.label]),
    [
      [1, 'Required by'],
      [2, 'Blocks'],
    ],
  )
  const ev = evidence({ ...source(items), claims: [block] }, 'What depends on this?', ['#/services/a'])
  assert.equal(ev.graphTrace.totalLinks, 3)
  assert.equal(ev.graphTrace.mode, 'Impact')
  assert.equal(ev.knowledge.length, 1)
})

test('selection, its neighbors and trace paths have priority over the chart window', () => {
  const rows = Array.from({ length: 220 }, (_, i) => row('project', 'pk' + i))
  const graph = knowledgeMap(
    [...rows, row('service', 's', { service: { dependencies: ['b'] } }), row('service', 'b')],
    [],
  )
  const result = mapWindow(
    graph,
    rows,
    's',
    rows.map((r) => r.id),
  )
  assert.equal(result.nodes.length, 180)
  assert.equal(result.links.length, 1)
  assert.equal(mapWindow(graph, rows, undefined, ['s', 'b']).links.length, 1)
})

test('certified concepts resolve to fresh evidence by ID with alias search and no invented record', () => {
  const items = [row('service', 's')]
  const claim = {
    app: 'slack',
    approved: true,
    automatic: true,
    id: 'proof',
    subjectId: 's',
    subject: 's',
    object: 'North',
    title: 'Source',
    quote: 's routes to North',
    relation: 'custom',
    pattern: { from: 'service', verb: 'routes to', to: 'region' },
    definition: { status: 'certified', aliases: ['forwards to'] },
  }
  const graph = knowledgeMap(items, [claim])
  const concept = graph.all.find((e) => e.type === 'region')
  assert.match(graph.searchIndex.get(concept.id), /forwards to/)
  assert.match(graph.searchIndex.get('s'), /forwards to/)
  const context = { ...source(items), claims: [claim], view: { selectedConceptId: concept.id, rows: [] } }
  const answer = evidence(context, 'Explain this selection')
  assert.equal(answer.knowledge[0].quote, claim.quote)
  assert.equal(answer.knowledge[0].automatic, true)
  assert.equal(answer.graphTrace.origin.title, 'North')
  assert.deepEqual(
    answer.records.map((r) => r.href),
    ['#/services/s'],
  )
  assert.equal(evidence({ ...context, claims: [] }, 'Explain').knowledge.length, 0)
})

test('all Span record kinds have a scoped agent interaction, with no global mentions for private data', () => {
  const items = exampleData(today).items
  for (const k of kinds) if (!items.some((r) => r.kind === k)) items.push(row(k, k))
  items.push(row('issue', 'private-child', { sourceId: 'mentoring' }))
  const view = source(items)
  const limited = {
    growth: 'team/maya?tab=growth',
    delegation: 'delegation',
    report: 'reports',
    pulse: 'health',
  }
  const all = recordMentions(view)
  const global = new Set(all.map((m) => m.href))
  assert.ok(!global.has('#/tasks/private-child'))
  assert.deepEqual(
    resolveMentions(view, ['#/tasks/private-child', '#/hiring/applicant-alex', '#/team/maya?tab=growth']),
    [],
  )
  for (const kind of kinds) {
    const r = items.find((r) => r.kind === kind)
    const href = '#/' + routeFor(r, view.page)
    if (['position', 'candidate'].includes(kind)) {
      assert.ok(!global.has(href))
      const brief = hiringBrief(items, r.id, today)
      assert.match(brief, kind === 'candidate' ? /Current stage/ : /seats filled/)
      assert.ok(!brief.includes(r.title))
      continue
    }
    const selected = limited[kind] ? source(items, limited[kind]) : view
    assert.equal(global.has(href), !limited[kind], kind)
    assert.ok(
      recordMentions(selected).some((m) => m.href === href),
      kind,
    )
    assert.deepEqual(resolveMentions(selected, [href, href]), [r], kind)
    assert.equal(evidence(selected, 'Summarize', [href]).records[0].href, href, kind)
  }
  const ic = recordMentions({ ...view, role: 'ic' })
  assert.ok(!ic.some((m) => m.href === '#/team/maya'))
  assert.ok(ic.some((m) => m.href === '#/services/ops-ledger'))
  const path = evidence(view, 'How are these connected?', ['#/projects/migrate', '#/services/ops-ledger'])
  assert.equal(path.graphTrace.path.length, 2)
  assert.deepEqual(
    path.graphTrace.path.map((step) => step.to.title),
    ['Leo Tran', 'Leo Tran'],
  )
})

test('local hiring lookup handles ambiguous names and never falls back to a model request', () => {
  const items = exampleData(today).items
  const person = items.find((r) => r.kind === 'candidate')
  assert.equal(hiringBrief(items, person.title.toUpperCase(), today), hiringBrief(items, person.id, today))
  assert.match(hiringBrief([...items, { ...person, id: 'duplicate' }], person.title, today), /Several/)
  for (const attached of [true, false]) {
    assert.throws(
      () =>
        requestBody(
          source(items),
          { question: 'Hiring status for ' + person.title, attached, history: [] },
          'codex',
        ),
      /locally/,
    )
  }
})
