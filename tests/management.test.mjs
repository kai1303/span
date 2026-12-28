import assert from 'node:assert/strict'
import { test } from 'node:test'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { managementOverview, exposurePaths } from '../src/domains/workspace/home/management.ts'
import { priorityQueue } from '../src/domains/workspace/home/priorityQueue.ts'
import { knowledgeMap, mapWindow } from '../src/domains/workspace/knowledgeMap.ts'
import { compareHome } from '../src/domains/workspace/home/visitChanges.ts'
import { followupKey } from '../src/domains/workspace/recommendations.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'

const today = '2026-12-28'
const { items } = exampleData(today)
const signals = dailyBriefing(items, today, [], []).flatMap((g) => g.items)

test('group linked commitments once and retain the real paths to downstream work', () => {
  const { priorities, overdue, unassigned } = managementOverview(signals, today)
  assert.equal(signals.length, 6)
  assert.equal(priorities.length, 3)
  assert.equal(overdue, 2)
  assert.equal(unassigned, 1)
  assert.equal(priorities[0].signal.id, 'Risk:processor')
  assert.deepEqual(priorities[0].related.map((s) => s.id).sort(), [
    'Commitment:pay-audit',
    'Commitment:pay-risk',
    'Commitment:update',
  ])
  const { paths, partial } = exposurePaths(priorities)
  assert.equal(partial, false)
  assert.equal(paths.length, 10)
  assert.equal(new Set(paths.map((p) => p.id)).size, 10)
  assert.deepEqual(paths.find((p) => p.path.id === 'pay-audit').via, ['processor', 'migrate', 'pay-audit'])
  assert.deepEqual(paths.find((p) => p.path.kind === 'service').via, [
    'ops-release-0',
    'ops-incident-0',
    'ops-checkout',
  ])
})
test('the agent and manager agree on priority order and a verified follow-up moves up', () => {
  const { priorities } = managementOverview(signals, today)
  const followups = new Set([followupKey(priorities[2].signal)])
  const ranked = managementOverview(signals, today, followups).priorities
  assert.equal(ranked[1].signal.id, priorities[2].signal.id)
  const source = {
    role: 'em',
    page: readRoute('#/home').page,
    items,
    today,
    briefing: { changes: [], missing: [] },
  }
  const result = evidence(source, 'What should I act on first?')
  assert.deepEqual(
    result.summary.dailyBriefing.map((s) => s.title),
    priorities.map((p) => p.signal.title),
  )
  assert.deepEqual(result.summary.dailyBriefing[0].priorityReasons, priorities[0].reasons)
})
test('visit comparison retains opaque signatures and reports only visible changes and approved evidence', async () => {
  const rows = [
    item('person', 'owner-k', 'Maya'),
    item('decision', 'launch-d', 'Ship today'),
    item('service', 'checkout-s', 'Checkout'),
    item('service', 'billing-s', 'Billing'),
    item('growth', 'private', 'Private notes'),
  ]
  const first = await compareHome(rows, [], today, 1)
  assert.deepEqual(first.updates, [])
  assert.doesNotMatch(JSON.stringify(first.visit), /owner-k|launch-d|Ship today|Checkout|private/)
  const changed = [
    rows[0],
    { ...rows[1], title: 'Ship later', target: today, owner: 'owner-k' },
    { ...rows[2], service: { dependencies: ['billing-s'] } },
    rows[3],
    { ...rows[4], title: 'Changed notes' },
  ]
  const claim = proof('link', 'Checkout', 'service', 'depends on', 'Billing', 'service', {
    relation: 'dependsOn',
    subjectId: 'checkout-s',
    objectId: 'billing-s',
    pattern: undefined,
  })
  const facts = [
    claim,
    { ...claim, id: 'hidden', subjectId: 'private' },
    { ...claim, id: 'hidden-doc', app: 'documents', url: '#/documents/private' },
    { ...claim, id: 'pending', approved: false },
  ]
  const result = await compareHome(changed, facts, today, 2, first.visit)
  assert.equal(result.updates.length, 3)
  assert.match(
    result.updates.find((u) => u.row?.id === 'launch-d').detail,
    /Maya.*Due 2026-12-28.*Decision revised/,
  )
  assert.ok(result.updates.some((u) => u.detail === 'Dependencies or links changed'))
  assert.deepEqual(
    result.updates.filter((u) => u.claim).map((u) => u.claim.id),
    ['link'],
  )
  assert.deepEqual((await compareHome(changed, facts, today, 3, result.visit)).updates, [])
})

test('merge direct attention records once and group affected tasks under the risk', () => {
  const queue = priorityQueue(items, today, managementOverview(signals, today).priorities)
  const ids = queue.all.map((row) => ('reminder' in row ? row.reminder.id : row.records[0].id))
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(queue.top.length, 5)
  assert.equal(queue.top[0].id, 'Risk:processor')
  assert.deepEqual(
    queue.linked
      .get('Risk:processor')
      .map((row) => row.reminder.id)
      .sort(),
    ['pay-receipts', 'pay-retries', 'review'],
  )
  assert.ok(queue.alerts.has('pay-retries'))
  assert.ok(queue.alerts.has('pay-audit'))
  assert.ok(!queue.alerts.has('migrate'))
  const model = knowledgeMap(items, [])
  assert.ok(queue.alerts.has('one'))
  assert.equal(model.entries.has('one'), false)
})

test('an overdue task gets a place in a large graph until resolved, without confusing equal titles', () => {
  const rows = Array.from({ length: 200 }, (_, i) => item('issue', 'task' + i, 'Same name'))
  const task = rows.at(-1)
  task.target = '2026-12-27'
  const model = knowledgeMap(rows, [])
  const queue = priorityQueue(rows, today, [])
  assert.deepEqual([...queue.alerts.keys()], [task.id])
  const graph = mapWindow(model, model.all, undefined, [...queue.alerts.keys()])
  assert.equal(graph.nodes.length, 180)
  assert.ok(graph.nodes.some((n) => n.id === task.id))
  task.status = 'Completed'
  assert.equal(priorityQueue(rows, today, []).alerts.size, 0)
})

test('manager recommendations stay attached to their own priority, including grouped tasks', () => {
  const queue = priorityQueue(items, today, managementOverview(signals, today).priorities)
  const attached = [...queue.advice.values()].flat().map(({ move }) => move.rows[0].id)
  assert.equal(attached.length, new Set(attached).size)
  assert.equal(queue.advice.get('Risk:processor')[0].move.id, 'risks')
  assert.equal(queue.advice.get('Commitment:pay-audit')[0].move.id, 'overdue')
  const { move } = queue.advice.get('reminder:pay-retries')[0]
  assert.deepEqual(
    move.rows.map((r) => r.id),
    ['pay-retries'],
  )
  assert.equal(queue.advice.get('reminder:mobile-card')[0].move.id, 'deadlines')
})

test('blocked work appears through the seventh day and leaves when the blocker clears', () => {
  const blocked = item('issue', 'blocked', 'Review', { labels: ['Blocked'], target: '2027-01-03' })
  const later = { ...blocked, id: 'later', target: '2027-01-04' }
  const queue = priorityQueue([blocked, later], today, [])
  assert.deepEqual(
    queue.all.map((row) => row.id),
    ['reminder:blocked'],
  )
  assert.match(queue.advice.get('reminder:blocked')[0].move.reason, /Blocked/)
  assert.equal(priorityQueue([{ ...blocked, labels: [] }], today, []).all.length, 0)
})
