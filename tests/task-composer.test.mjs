import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { taskRecords } from '../src/domains/workspace/taskPlan.ts'

const project = { ...draftItem('project', true), title: 'Rollout' }
const task = { ...draftItem('issue'), title: '  Launch  ', target: '2028-01-31' }
const plan = { task, children: [], count: 3 }

test('create one issue without mutating the input or repeating by default', () => {
  assert.deepEqual(taskRecords(plan, [], 1000), [{ ...task, title: 'Launch', updated: 1000 }])
  assert.equal(task.title, '  Launch  ')
  assert.equal(taskRecords({ ...plan, task: { ...task, status: 'Completed' } }, [], 42)[0].completedAt, 42)
})

test('monthly tasks keep their original day and link each child to its own parent', () => {
  const rows = taskRecords(
    {
      ...plan,
      task: { ...task, projectId: project.id },
      children: ['  Smoke test '],
      repeat: 'Monthly',
    },
    [project],
  )
  assert.equal(new Set(rows.map((r) => r.id)).size, 6)
  assert.ok(rows.every((r) => r.projectId === project.id && r.team))
  assert.deepEqual(
    rows.filter((_, i) => i % 2 === 0).map((r) => r.target),
    ['2028-01-31', '2028-02-29', '2028-03-31'],
  )
  for (const index of [1, 3, 5]) {
    assert.equal(rows[index].sourceId, rows[index - 1].id)
    assert.equal(rows[index].title, 'Smoke test')
  }
})

test('weekly and daily repeats do not duplicate focus reservations', () => {
  for (const [repeat, date] of [
    ['Weekly', '2028-02-07'],
    ['Daily', '2028-02-01'],
  ]) {
    const [first, next] = taskRecords(
      { ...plan, task: { ...task, focusDate: task.target, focusTime: '10:00' }, repeat },
      [],
    )
    assert.equal(first.focusDate, task.target)
    assert.equal(next.target, date)
    assert.equal(next.focusDate, undefined)
    assert.equal(next.focusTime, undefined)
  }
})

test('invalid drafts do not produce partial batches', () => {
  const weekly = { ...plan, repeat: 'Weekly' }
  assert.throws(() => taskRecords(plan, [task]), /Reopen/)
  assert.throws(() => taskRecords({ ...plan, children: [' '] }, []), /title/)
  assert.throws(() => taskRecords({ ...weekly, task: { ...task, target: '' } }, []), /due date/)
  for (const count of [1, 2.5, 53]) assert.throws(() => taskRecords({ ...weekly, count }, []), /occurrences/)
  assert.throws(
    () =>
      taskRecords(
        { ...weekly, task: { ...task, attachments: [{ name: 'test', size: 1, base64: 'YQ==' }] } },
        [],
      ),
    /attachments/,
  )
  assert.throws(() => taskRecords({ ...plan, task: { ...task, projectId: project.id } }, []), /project/)
})
