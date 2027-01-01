import assert from 'node:assert/strict'
import test from 'node:test'
import {
  pullFeedIssue,
  pullQueue,
  pullStatus,
  waitingOn,
  followUp,
} from '../src/domains/workspace/personalPulls.ts'
import { samplePulls, contributorFlow } from '../src/domains/workspace/samplePulls.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'
import { attention } from '../src/domains/workspace/domain.ts'
import { conceptId, knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { contributorRoute, contributorTaskSection } from '../src/shell/contributorNavigation.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { draftItem } from '../src/workspace.ts'

const now = Date.parse('2026-12-28T00:00:00Z')
const samples = samplePulls(now)
const selected = { personal: true, repos: ['Span-Example/Search'] }
const { mine, reviews, approvals } = pullQueue(selected, samples)
test('only selected personal data enters the two queues, with actionable and oldest reviews first', () => {
  assert.deepEqual(
    mine.map((pr) => pr.number),
    [482, 478, 476],
  )
  assert.deepEqual(mine.map(pullStatus), ['Checks failed', 'Approval needed', 'Ready to merge'])
  assert.deepEqual(
    approvals.map((pr) => pr.number),
    [478],
  )
  assert.deepEqual(
    reviews.map((pr) => pr.author),
    ['leo', 'maya'],
  )
  for (const s of [null, { ...selected, personal: false }, { ...selected, repos: [] }]) {
    const q = pullQueue(s, samples)
    assert.equal(q.mine.length + q.reviews.length + q.approvals.length, 0)
  }
  assert.equal(pullQueue(selected, [{ ...samples[0], personal: undefined }]).partial, true)
  assert.equal(pullStatus({ ...mine[2], draft: true }), 'Draft')
  assert.equal(pullStatus({ ...mine[2], decision: 'CHANGES_REQUESTED' }), 'Changes requested')
  assert.equal(pullStatus({ ...mine[2], merge: 'UNKNOWN' }), 'Merge unknown')
})

test('waiting on includes active dependencies and labeled tasks, reminders use the existing Inbox', () => {
  const row = (kind, id, extra) => ({ ...draftItem(kind), id, title: id, ...extra })
  const follow = row('issue', 'follow', followUp('2026-12-31', mine[1]))
  assert.equal(follow.target, '2027-01-01')
  assert.deepEqual(follow.labels, ['Waiting on', 'span-example/search#478'])
  const items = [
    row('issue', 'blocked', { labels: ['BLOCKED'] }),
    follow,
    row('issue', 'done', { labels: ['Waiting on'], status: 'Completed' }),
    row('risk', 'dep', { category: 'Dependency', target: '2026-12-30' }),
    row('project', 'upstream', { status: 'Completed' }),
    row('risk', 'resolved', { category: 'Dependency', sourceId: 'upstream' }),
    row('risk', 'risk', { category: 'Risk' }),
  ]
  assert.deepEqual(
    waitingOn(items).map((r) => r.id),
    ['dep', 'follow', 'blocked'],
  )
  assert.equal(attention([follow], '2027-01-01')[0].reason, 'today')
  assert.deepEqual(waitingOn([{ ...follow, status: 'Canceled' }]), [])
})

test('[tasks] IC task bookmarks retain aliases, task details, queue modes and encoded PR filters', () => {
  for (const path of ['tasks', 'issues', 'views', 'my/issues', 'workspace/views', 'team/issues']) {
    const route = contributorRoute('#/' + path)
    assert.equal(contributorTaskSection(route.page.key).selected.label, 'Tasks')
    assert.equal(route.id, undefined)
    const detail = contributorRoute('#/' + path + '/trace')
    assert.equal(detail.page.key, 'tasks')
    assert.equal(detail.id, 'trace')
  }
  assert.equal(contributorRoute('#/waiting-on').page.key, 'waiting-on')
  for (const reviews of [false, true]) {
    const url = '#/pull-requests' + (reviews ? '?view=reviews' : '')
    const page = contributorRoute(url).page
    assert.equal(page.key, 'pull-requests')
    assert.equal(page.reviewInbox, reviews)
    assert.equal(page.pullFilter, '')
    const filtered = contributorRoute(url + (reviews ? '&' : '?') + 'pr=org%2Frepo%23481')
    assert.equal(filtered.page.reviewInbox, reviews)
    assert.equal(filtered.page.pullFilter, 'org/repo#481')
    assert.equal(contributorTaskSection(filtered.page.key).selected.label, 'Pull requests')
  }
  assert.equal(readRoute('#/waiting-on').page.key, 'home')
  assert.equal(readRoute('#/pull-requests').page.key, 'home')
})

test('Linked tasks retain their original detail URL and PR evidence follows Flow', () => {
  const { items } = contributorExample()
  const task = items.find((r) => r.id === 'trace')
  for (const path of ['waiting-on', 'pull-requests', 'pull-requests?view=reviews'])
    assert.equal(routeFor(task, contributorRoute('#/' + path).page), 'tasks/trace')
  const id = conceptId('pull request', mine[0].key)
  const map = knowledgeMap(items, [], undefined, 'workspace', { pulls: contributorFlow(now), now })
  assert.ok(map.links.some((l) => l.from === id && l.to === 'trace' && l.predicate === 'addressesTask'))
  assert.ok(!map.entries.has(conceptId('pull request', mine[1].key)))
  assert.ok(!knowledgeMap(items, []).entries.has(id))
})

test('offline, failed, paused, stale or unselected syncs never look like an empty live queue', () => {
  const data = { synced: now / 1000, selection: selected, error: null, paused: false }
  assert.equal(pullFeedIssue(data, false, now), '')
  assert.ok(pullFeedIssue(data, true, now))
  for (const patch of [
    { paused: true },
    { error: 'incomplete' },
    { selection: null },
    { synced: now / 1000 - 1801 },
  ])
    assert.ok(pullFeedIssue({ ...data, ...patch }, false, now))
})
