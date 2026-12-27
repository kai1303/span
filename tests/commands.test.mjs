import test from 'node:test'
import assert from 'node:assert/strict'
import { commandResults } from '../src/design-system/commands.ts'
import { createShortcutReader } from '../src/shell/shortcuts.ts'

const entries = [
  { id: 'create', group: 'Projects', type: 'action', label: 'Create new project…' },
  { id: 'page', group: 'Navigation', type: 'navigation', label: 'Go to Projects' },
  { id: 'task', group: 'Records', type: 'record', label: 'Review checkout', keywords: 'payment project' },
  { id: 'project', group: 'Records', type: 'record', label: 'Payment project' },
]

test('browsing keeps groups and labels each group once', () => {
  assert.deepEqual(
    commandResults(entries, '  ').map((row) => row.heading),
    ['Projects', 'Navigation', 'Records', ''],
  )
})
test('search combines actions, navigation and records with title matches first', () => {
  assert.deepEqual(
    commandResults(entries, ' Project ').map((row) => [row.heading, row.entry.id]),
    [
      ['', 'create'],
      ['Navigation', 'page'],
      ['Quick results for "Project"', 'project'],
      ['', 'task'],
    ],
  )
  assert.deepEqual(
    commandResults(entries, 'payment CHECK').map((row) => row.entry.id),
    ['task'],
  )
  assert.deepEqual(commandResults(entries, 'zero matches'), [])
})
test('command and creation shortcuts respect modifiers, timeout, focus and repeat', () => {
  const read = createShortcutReader()
  const key = (key, timeStamp, overrides = {}, blocked = false) =>
    read({ key, timeStamp, ...overrides }, blocked)
  assert.equal(key('k', 1, { metaKey: true }), 'search')
  assert.equal(key('k', 2, { ctrlKey: true }), 'search')
  assert.equal(key('k', 3, { ctrlKey: true, shiftKey: true }), undefined)
  assert.equal(key('c', 4), 'issue')
  assert.equal(key('c', 5, { repeat: true }), undefined)
  assert.equal(key('n', 6), undefined)
  assert.equal(key('p', 106), 'project')
  assert.equal(key('p', 107), undefined)
  key('n', 110)
  assert.equal(key('d', 130), 'document')
  key('n', 150)
  assert.equal(key('p', 1400), undefined)
  key('n', 1500)
  assert.equal(key('d', 1600, {}, true), undefined)
  assert.equal(key('d', 1650), undefined)
  assert.equal(key('k', 1700, { metaKey: true }, true), undefined)
})

test('project navigation and creation are distinct and a stray key cancels a sequence', () => {
  const read = createShortcutReader()
  read({ key: 'g', timeStamp: 0 }, false)
  assert.equal(read({ key: 'p', timeStamp: 250 }, false), 'projects')
  read({ key: 'g', timeStamp: 350 }, false)
  assert.equal(read({ key: 'd', timeStamp: 410 }, false), undefined)
  assert.equal(read({ key: 'p', timeStamp: 430 }, false), undefined)
})
