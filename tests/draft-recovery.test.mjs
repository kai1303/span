import test from 'node:test'
import assert from 'node:assert/strict'
import { Drafts } from '../src/editor/drafts.ts'
import { draftItem } from '../src/workspace.ts'

const item = { ...draftItem('issue'), title: 'Original' }

test('blur before Discard and navigation cannot retry a failed save', async () => {
  let attempts = 0
  const drafts = new Drafts(
    async () => {
      if (++attempts === 1) throw Error('Offline')
    },
    () => {},
  )
  const input = drafts.forRecord(item)
  input.update({ title: 'Unwanted' })
  assert.equal(await input.commit(), false)
  assert.equal(await drafts.flush(item.id), false)
  assert.equal(await drafts.forRecord(item).finish(), false)
  drafts.forRecord(item).discard()
  assert.equal(attempts, 1)
  assert.equal(drafts.pending, false)
  assert.equal(drafts.forRecord(item).item.title, 'Original')
})

test('the debounce timer for edits made during a request cannot retry a failed follow-up', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = Promise.withResolvers()
  let attempts = 0
  const drafts = new Drafts(
    async () => {
      if (++attempts === 1) return first.promise
      if (attempts === 2) throw Error('Offline')
    },
    () => {},
  )
  const input = drafts.forRecord(item)
  input.update({ title: 'First' })
  const saving = input.commit()
  input.update({ title: 'Second' })
  first.resolve()
  assert.equal(await saving, false)
  t.mock.timers.tick(1000)
  assert.equal(attempts, 2)
  assert.equal(drafts.forRecord(item).error, 'Offline')
  assert.equal(await drafts.forRecord(item).commit(), true)
  assert.equal(attempts, 3)
})

test('leaving a second failed record does not retry it while another error is outstanding', async () => {
  let attempts = 0
  const drafts = new Drafts(
    async () => {
      attempts++
      throw Error('Offline')
    },
    () => {},
  )
  for (const id of ['first', 'second']) {
    const input = drafts.forRecord({ ...item, id })
    input.update({ title: 'Changed' })
    await input.commit()
  }
  assert.equal(await drafts.flush('second'), false)
  assert.equal(attempts, 2)
})
