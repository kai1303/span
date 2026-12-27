import test from 'node:test'
import assert from 'node:assert/strict'
import { Drafts } from '../src/editor/drafts.ts'
import { draftItem, kinds } from '../src/workspace.ts'
import { readRoute, routeFor, pages } from '../src/shell/navigation.ts'
import { record } from '../server/input.ts'

const item = { ...draftItem('issue'), title: 'Review' }
test('all seven domains and every kind support shareable record links', () => {
  const groups = new Set()
  for (const kind of kinds) {
    const row = { ...item, kind }
    const { page, id } = readRoute('#/' + routeFor(row, pages[0]))
    groups.add(page.group)
    assert.equal(id, item.id)
    assert.equal(page.kind, kind === 'link' ? 'document' : kind)
  }
  assert.equal(groups.size, 7)
})
test('project edits keep the saved header title and distinguish typing from an in-flight save', async () => {
  const project = { ...draftItem('project'), title: 'Platform reliability' }
  const { promise, resolve } = Promise.withResolvers()
  const store = new Drafts(
    () => promise,
    () => {},
  )
  const read = () => store.forRecord(project)
  read().update({ title: 'Reliability' })
  assert.equal(read().item.title, 'Reliability')
  assert.equal(read().savedTitle, project.title)
  assert.equal(read().persisting, false)
  const done = read().commit()
  assert.equal(read().persisting, true)
  resolve()
  assert.equal(await done, true)
  assert.equal(read().persisting, false)
  assert.equal(store.forRecord({ ...project, title: 'Reliability' }).savedTitle, 'Reliability')
})
test('clearing a title while renaming only triggers validation on commit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const store = new Drafts(
    async () => assert.fail('Invalid title reached storage'),
    () => {},
  )
  const draft = store.forRecord(item)
  draft.update({ title: 'Partial' })
  draft.update({ title: ' ' })
  t.mock.timers.tick(1000)
  assert.equal(store.pending, true)
  assert.equal(store.failed, undefined)
  assert.equal(await draft.commit(), false)
  assert.equal(store.failed.error, 'Enter a title.')
})
test('a previous save finishing mid-rename leaves the empty draft quiet and editable', async () => {
  const { promise, resolve } = Promise.withResolvers()
  const store = new Drafts(
    () => promise,
    () => {},
  )
  const draft = store.forRecord(item)
  draft.update({ summary: 'New summary' })
  const done = draft.commit()
  draft.update({ title: '' })
  resolve()
  await done
  assert.equal(store.failed, undefined)
  assert.equal(store.forRecord(item).item.title, '')
  assert.equal(await draft.commit(), false)
  assert.equal(store.failed.error, 'Enter a title.')
})
test('edits during an active save are serialized, preserving subsequent and cleared fields', async () => {
  const calls = []
  const { promise, resolve } = Promise.withResolvers()
  const store = new Drafts(
    async (_, patch) => {
      calls.push(patch)
      await promise
    },
    () => {},
  )
  const draft = store.forRecord(item)
  draft.update({ priority: 'High', title: 'First' })
  const first = draft.commit()
  draft.update({ priority: undefined, title: 'Second' })
  const second = draft.commit()
  assert.equal(calls.length, 1)
  resolve()
  assert.deepEqual(await Promise.all([first, second]), [true, true])
  assert.deepEqual(calls, [
    { priority: 'High', title: 'First' },
    { priority: undefined, title: 'Second' },
  ])
  assert.equal(store.pending, false)
})
test('invalid or failed drafts survive navigation, support retry and explicit discard', async () => {
  let fail = true
  const state = new Drafts(
    async () => {
      if (fail) throw Error('Offline')
    },
    () => {},
  )
  const draft = state.forRecord(item)
  draft.update({ title: '' })
  assert.equal(await draft.commit(), false)
  assert.equal(state.failed.error, 'Enter a title.')
  draft.update({ title: 'Ready' })
  assert.equal(await draft.commit(), false)
  assert.equal(state.forRecord(item).item.title, 'Ready')
  assert.equal(state.failed.error, 'Offline')
  fail = false
  assert.equal(await draft.commit(), true)
  draft.update({ title: '' })
  await draft.commit()
  state.forRecord(item).discard()
  assert.equal(state.pending, false)
})
test('the import contract accepts valid comments and rejects invalid labels or priorities', () => {
  const row = {
    ...item,
    priority: 'High',
    labels: ['Follow up'],
    comments: [{ id: 'hi', at: 1, body: 'Ship it' }],
  }
  assert.deepEqual(record.parse(row), row)
  for (const patch of [{ priority: 'P1' }, { labels: [''] }, { comments: [{ body: 'Missing ID' }] }]) {
    assert.equal(record.safeParse({ ...row, ...patch }).success, false)
  }
})
