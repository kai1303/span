import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { traceLinks } from '../src/shell/traceLinks.ts'
import { evidence } from '../src/shell/agentEvidence.ts'

const row = (kind, id, fields) => ({ ...draftItem(kind), id, title: id, ...fields })
function source(path, items) {
  const { page, id } = readRoute('#/' + path)
  return { page, id, items, item: items.find((r) => r.id === id), today: '2026-12-27' }
}

function links(context) {
  const rows = [context.currentRecord, ...context.records].filter(Boolean)
  const nodes = new Map(rows.map((r) => [r.node, r.href]))
  assert.equal(nodes.size, rows.length)
  return context.relationships.map(({ from, relation, to }) => {
    assert.ok(nodes.has(from) && nodes.has(to))
    return [nodes.get(from), relation, nodes.get(to)]
  })
}

test('an attached task follows its project to the objective and project owner', () => {
  const ticket = source('tasks/review', exampleData().items)
  const question = 'Which objective does this support and who owns the project?'
  for (const agent of ['codex', 'claude', 'gemini', 'opencode']) {
    const { context } = requestBody(ticket, { question, attached: true, history: [] }, agent)
    const paths = links(context)
    assert.ok(
      paths.some(([a, r, b]) => a === '#/tasks/review' && r === 'inProject' && b === '#/projects/migrate'),
    )
    assert.ok(
      paths.some(
        ([a, r, b]) => a === '#/projects/migrate' && r === 'supports' && b === '#/objectives/payments',
      ),
    )
    assert.ok(paths.some(([a, r, b]) => a === '#/projects/migrate' && r === 'ownedBy' && b === '#/team/leo'))
    assert.equal(context.currentRecord.owner, undefined)
    assert.equal(context.records.length, 3)
    assert.doesNotMatch(JSON.stringify(context), /Platform reliability|Lead a production readiness review/)
  }
})

test('project dependencies preserve the risk, upstream direction and owner even under record pressure', () => {
  const items = [
    row('project', 'shipping'),
    ...Array.from({ length: 80 }, (_, n) =>
      row('issue', 'other-' + n, { projectId: 'shipping', body: 'x'.repeat(450) }),
    ),
    row('risk', 'review', { projectId: 'shipping', category: 'Dependency', sourceId: 'upstream' }),
    row('project', 'upstream', { owner: 'owner', body: 'unrequested body' }),
    row('person', 'owner', { body: 'private bio' }),
  ]
  const context = evidence(source('projects/shipping', items), 'Who owns the upstream dependency?')
  assert.deepEqual(links(context).slice(0, 3), [
    ['#/risks/review', 'inProject', '#/projects/shipping'],
    ['#/risks/review', 'dependsOn', '#/projects/upstream'],
    ['#/projects/upstream', 'ownedBy', '#/team/owner'],
  ])
  assert.equal(context.partial, true)
  assert.ok(context.records.length <= 24 && JSON.stringify(context).length <= 10500)
  assert.doesNotMatch(JSON.stringify(context), /unrequested body|private bio/)
})

test('incident causes, fixes and service dependencies use explicit references in either direction', () => {
  const { items } = exampleData()
  const question = 'Which deployment caused this, what fixed it and which services depend on this service?'
  const context = evidence(source('incidents/ops-incident-23', items), question)
  const paths = links(context)
  assert.ok(
    paths.some(
      ([a, r, b]) =>
        a === '#/incidents/ops-incident-23' && r === 'causedBy' && b === '#/deployments/ops-release-23',
    ),
  )
  assert.ok(
    paths.some(
      ([a, r, b]) =>
        a === '#/deployments/ops-release-15' && r === 'fixes' && b === '#/incidents/ops-incident-23',
    ),
  )
  assert.ok(
    paths.some(
      ([a, r, b]) => a === '#/incidents/ops-incident-23' && r === 'affects' && b === '#/services/ops-build',
    ),
  )
  assert.doesNotMatch(JSON.stringify(context), /https?:|runbook|repository/)
  const dependencies = links(
    evidence(source('services/ops-ledger', items), 'Which services depend on Ledger?'),
  )
  assert.ok(
    dependencies.some(
      ([a, r, b]) => a === '#/services/ops-checkout' && r === 'dependsOn' && b === '#/services/ops-payments',
    ),
  )
})

test('graph respects edits, missing links, member tabs, and detached requests', () => {
  const items = [
    row('issue', 'open', { projectId: 'previous' }),
    row('project', 'previous'),
    row('project', 'current', { owner: 'maya', objectiveId: 'missing' }),
    row('person', 'maya'),
    row('growth', 'private-growth', { people: ['maya'] }),
    row('candidate', 'private-candidate', { projectId: 'current' }),
    row('meeting', 'private-meeting', { projectId: 'current', category: '1:1', people: ['maya'] }),
    row('issue', 'private-child', { projectId: 'current', sourceId: 'private-meeting' }),
    row('project', 'unrelated', { owner: 'maya' }),
  ]
  const ticket = source('tasks/open', items)
  ticket.item = { ...ticket.item, projectId: 'current' }
  const question = 'Which projects, tasks, people and meetings are related?'
  const context = evidence(ticket, question)
  assert.deepEqual(links(context)[0], ['#/tasks/open', 'inProject', '#/projects/current'])
  assert.doesNotMatch(JSON.stringify(context), /private-|previous|missing|unrelated/)
  assert.deepEqual(evidence(source('team/maya?tab=access', items), question).records, [])
  assert.deepEqual(requestBody(ticket, { question, attached: false, mentions: ['#/projects/current'] }), {
    question,
  })
})

test('page matches and explicit mentions keep their bridge without expanding other collections', () => {
  const { items } = exampleData()
  const paths = links(evidence(source('tasks', items), 'Which objective does Review API proposal support?'))
  assert.ok(
    paths.some(
      ([a, r, b]) => a === '#/projects/migrate' && r === 'supports' && b === '#/objectives/payments',
    ),
  )
  const selected = evidence(source('documents', items), 'Which objective?', ['#/tasks/review'])
  assert.equal(selected.records[0].href, '#/tasks/review')
  assert.ok(links(selected).some(([a, r]) => a === '#/projects/migrate' && r === 'supports'))
  assert.deepEqual(evidence(source('reports', items), 'Who owns the project?').relationships, [])
})

test('local trace follows explicit links, handles cycles and ignores duplicates and dangling IDs', () => {
  const service = (id, ...dependencies) => row('service', id, { service: { dependencies } })
  const items = [
    service('a', 'b', 'b', 'a', 'missing'),
    service('b', 'c'),
    service('c', 'b', 'd'),
    service('d', 'e'),
    service('e'),
  ]
  const root = source('services/a', items)
  assert.equal(traceLinks(root), 'a\n• Depends on · b\n\nb\n• Depends on · c\n\nc\n• Depends on · d')
  const context = evidence(root, 'Service dependencies')
  assert.equal(links(context).length, 4)
  assert.equal(context.records.length, 3)
  assert.doesNotMatch(JSON.stringify(context), /missing|services\/e/)
  assert.equal(traceLinks(source('team/maya?tab=feedback', exampleData().items)), undefined)
})

test('same display codes stay distinct and a removed relationship disappears on the next turn', () => {
  const a = row('project', '12345678-a', { title: 'Release' })
  const b = row('project', '12345678-b', { title: 'Release' })
  const issue = row('issue', 'task', { projectId: a.id, sourceId: b.id })
  const ticket = source('tasks/task', [issue, a, b])
  const first = evidence(ticket, 'Projects')
  assert.equal(first.records[0].code, first.records[1].code)
  assert.deepEqual(links(first), [
    ['#/tasks/task', 'inProject', '#/projects/12345678-a'],
    ['#/tasks/task', 'sourcedFrom', '#/projects/12345678-b'],
  ])
  ticket.item = { ...issue, sourceId: undefined }
  assert.deepEqual(links(evidence(ticket, 'Projects')), links(first).slice(0, 1))
})
