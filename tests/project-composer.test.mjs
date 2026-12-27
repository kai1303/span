import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { projectRecords, milestone } from '../src/domains/delivery/projectPlan.ts'
import { projectMilestones } from '../src/domains/delivery/tracking.ts'
import { dependencies } from '../src/domains/delivery/review.ts'
const upstream = { ...draftItem('project'), title: 'API launch' }
const owner = { ...draftItem('person'), title: 'Jordan' }
const items = [upstream, owner]
const project = {
  ...draftItem('project', true),
  title: '  Pilot ',
  owner: owner.id,
  people: [owner.id],
  projectIcon: 'Rocket',
  projectColor: '#234abc',
  priority: 'High',
  summary: 'Checkout',
  labels: ['Launch'],
  body: '## Test',
}
const launch = {
  ...milestone(project),
  title: ' Public release ',
  target: '2027-02-05',
  body: 'Verify availability.',
}
const plan = { project, milestones: [launch], dependencies: [upstream.id, upstream.id] }
test('one project draft produces a validated batch including deduplicated dependencies and milestones', () => {
  const rows = projectRecords(plan, items, 1024)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], { ...project, title: 'Pilot', updated: 1024 })
  assert.ok(rows.every((r) => r.team && r.updated === 1024))
  assert.equal(rows[1].body, launch.body)
  assert.equal(projectMilestones(project.id, rows)[0].target, launch.target)
  assert.equal(dependencies(rows[0], [...items, ...rows])[0].record.id, upstream.id)
  assert.equal(project.title, '  Pilot ')
})
test('a stale reference, duplicate submission, invalid dates or blank milestone prevents the batch', () => {
  assert.throws(() => projectRecords(plan, [...items, project]), /already exists/)
  assert.throws(() => projectRecords(plan, [upstream]), /owner/)
  assert.throws(() => projectRecords(plan, [owner]), /upstream/)
  assert.throws(
    () =>
      projectRecords({ ...plan, project: { ...project, start: '2027-04-01', target: '2027-02-02' } }, items),
    /Target/,
  )
  assert.throws(() => projectRecords({ ...plan, milestones: [milestone(project)] }, items), /name/)
})
test('a completed project has a completion timestamp and does not require milestones', () => {
  const rows = projectRecords(
    { project: { ...project, status: 'Completed' }, milestones: [], dependencies: [] },
    items,
    1024,
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].completedAt, 1024)
})
test(
  'project and children survive a ClickHouse restart in a single revision',
  { skip: process.env.TEST_CLICKHOUSE !== '1' },
  async () => {
    const { isolatedWorkspace } = await import('./rest-fixture.mjs')
    await isolatedWorkspace(async (restart) => {
      const root = 'http://127.0.0.1:5188/api/v1/workspaces/example'
      const write = async (rows, revision) =>
        fetch(root + '/imports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"' },
          body: JSON.stringify({ items: rows, descriptions: {} }),
        })
      const rows = projectRecords(plan, items, 1024)
      assert.equal((await write(items, 0)).status, 200)
      const bad = rows.map((r) => (r.kind === 'issue' ? { ...r, title: '' } : r))
      assert.equal((await write(bad, 1)).status, 422)
      assert.equal((await write(rows, 1)).status, 200)
      await restart()
      const snapshot = await (await fetch(root)).json()
      assert.equal(snapshot.revision, 2)
      for (const record of rows)
        assert.deepEqual(
          snapshot.data.items.find((i) => i.id === record.id),
          record,
        )
      assert.equal((await write(rows, 1)).status, 412)
    })
  },
)
