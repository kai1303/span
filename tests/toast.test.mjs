import assert from 'node:assert/strict'
import test from 'node:test'
import { toast, notifyTask } from '../src/design-system/primitives/notifications.ts'

const current = () => toast.getState().toasts.at(-1)
const messages = { loading: 'Saving…', success: 'Saved', error: 'Save failed' }
test.afterEach(() => toast.dismiss(undefined, { immediate: true }))

test('a completed action updates its pending notification in place', async () => {
  const saved = notifyTask(Promise.resolve(42), messages)
  const id = current().id
  assert.equal(current().type, 'loading')
  assert.equal(await saved, 42)
  assert.equal(current().id, id)
  assert.equal(current().title, 'Saved')
  assert.ok(current().duration > 0)
})

test('failure remains dismissible and reaches the form', async () => {
  const error = Error('Invalid data')
  await assert.rejects(notifyTask(Promise.reject(error), messages), error)
  assert.equal(current().type, 'error')
  assert.equal(current().duration, 0)
  assert.equal(toast.getState().alert.trim(), 'Save failed')
})

test('a late response cannot overwrite a newer operation with the same loading label', async () => {
  const first = Promise.withResolvers()
  const waiting = notifyTask(first.promise, messages)
  await notifyTask(Promise.resolve(), { ...messages, success: 'Second saved' })
  first.resolve()
  await waiting
  assert.equal(current().title, 'Second saved')
})
