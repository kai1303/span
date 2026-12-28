import test from 'node:test'
import assert from 'node:assert/strict'
import { pages, readRoute, routeFor } from '../src/shell/navigation.ts'
import { memberPath, memberTab, memberTabs } from '../src/domains/people/memberRoutes.ts'
import { memberSnapshot } from '../src/domains/people/snapshot.ts'
import { draftItem } from '../src/workspace.ts'

test('People keeps member sections under Team alongside Hiring, Onboarding, Offboarding and Delegation', () => {
  assert.deepEqual(
    pages.filter((p) => p.group === 'People').map((p) => p.key),
    ['team', 'hiring', 'onboarding', 'offboarding', 'delegation'],
  )
  for (const tab of memberTabs) {
    const { page, id } = readRoute('#/' + memberPath('member 2', tab))
    assert.equal(page.key, 'team')
    assert.equal(id, 'member 2')
    assert.equal(memberTab(page.memberTab), tab)
  }
  assert.equal(memberTab('unknown'), 'Overview')
  assert.equal(readRoute('#/' + memberPath('ari', '1:1s', true)).page.key, 'stakeholders')
})
test('legacy people links keep their selection and records remain accessible', () => {
  for (const [old, tab] of [
    ['one-on-ones', '1:1s'],
    ['growth', 'Growth'],
    ['growth?tab=feedback', 'Feedback'],
  ]) {
    const { page, id } = readRoute('#/' + old + (old.includes('?') ? '&' : '?') + 'person=maya')
    assert.equal(page.key, 'team')
    assert.equal(id, 'maya')
    assert.equal(memberTab(page.memberTab), tab)
  }
  const growth = { kind: 'growth', id: 'goal1' }
  assert.equal(readRoute('#/' + routeFor(growth, pages[0])).id, growth.id)
})
test('overview counts active member work, explicit 1:1 follow-ups and goals separately', () => {
  const row = (kind, id, extra = {}) => ({
    ...draftItem(kind),
    id,
    status: 'Planned',
    people: ['maya'],
    ...extra,
  })
  const maya = row('person', 'maya', { people: [] })
  const next = row('meeting', 'session', { category: '1:1', start: '2026-12-26', time: '11:00', minutes: 30 })
  const items = [
    maya,
    next,
    row('project', 'lead', { owner: 'maya' }),
    row('project', 'closed', { owner: 'maya', status: 'Completed' }),
    row('issue', 'task', { owner: 'maya' }),
    row('commitment', 'follow', { sourceId: 'session' }),
    row('issue', 'done', { status: 'Completed', sourceId: 'session' }),
    row('issue', 'other', { owner: 'leo', people: ['leo'] }),
    row('growth', 'goal', { category: 'Growth goal' }),
    row('growth', 'review', { category: 'Performance review' }),
    row('growth', 'feedback', { category: 'Feedback' }),
    row('growth', 'past', { category: 'Growth goal', status: 'Canceled' }),
  ]
  const now = new Date('2026-12-26T09:00')
  const result = memberSnapshot(maya, items, now)
  assert.equal(result.next, next)
  assert.deepEqual(
    result.metrics.map((m) => m.value),
    [1, 2, 1, 1],
  )
  assert.deepEqual(
    result.followUps.map((r) => r.id),
    ['follow'],
  )
  assert.deepEqual(
    memberSnapshot({ id: 'unknown' }, items, now).metrics.map((m) => m.value),
    [0, 0, 0, 0],
  )
})
