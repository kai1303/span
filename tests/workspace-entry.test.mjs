import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryRole, workspaceLink, setupEntry } from '../src/shell/entry.ts'
import { openTasks } from '../src/domains/workspace/domain.ts'
import { draftItem } from '../src/workspace.ts'

test('bare workspace URLs offer role selection and existing deep links keep their destination', () => {
  const role = (path) => entryRole(new URL(path, 'http://localhost/'))
  assert.equal(role('/'), undefined)
  assert.equal(role('/?example'), undefined)
  assert.equal(role('/?role=other'), undefined)
  assert.equal(role('/?example#/team/leo?tab=growth'), 'em')
  assert.equal(role('/?role=ic#/tasks/review'), 'ic')
  assert.equal(role('/?role=em#/home'), 'em')
})

test('role links keep example and personal workspaces separate, including the return to the chooser', () => {
  for (const example of [false, true]) {
    for (const role of ['ic', 'em', undefined]) {
      const link = new URL(workspaceLink(example, role), 'http://localhost/')
      assert.equal(link.searchParams.has('example'), example)
      assert.equal(entryRole(link), role)
      assert.equal(link.hash, role ? '#/home' : '')
    }
  }
})

test('IC Home shows open tasks by due date followed by undated work', () => {
  const task = draftItem('issue')
  const items = [
    { ...task, id: 'undated' },
    { ...task, id: 'today', target: '2026-12-27' },
    { ...task, id: 'done', status: 'Completed' },
    { ...task, id: 'late', target: '2026-12-26' },
    { ...task, id: 'canceled', status: 'Canceled' },
    draftItem('decision'),
  ]
  const queue = openTasks(items, '2026-12-27')
  assert.deepEqual(
    queue.map(({ r }) => r.id),
    ['late', 'today', 'undated'],
  )
  assert.equal(queue[0].label, 'Overdue')
})

test('both personal workspaces offer setup on entry, preserving the chooser, examples and deep links', () => {
  assert.equal(setupEntry(undefined, false, ''), false)
  for (const role of ['em', 'ic']) {
    for (const hash of ['', '#/', '#/home']) {
      assert.equal(setupEntry(role, false, hash), true)
      assert.equal(setupEntry(role, true, hash), false)
    }
    for (const hash of ['#/integrations', '#/inbox', '#/tasks/review', '#/calendar', '#/team'])
      assert.equal(setupEntry(role, false, hash), false)
  }
})
