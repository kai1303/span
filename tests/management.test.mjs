import assert from 'node:assert/strict'
import { test } from 'node:test'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { managementOverview, exposurePaths } from '../src/domains/workspace/home/management.ts'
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
