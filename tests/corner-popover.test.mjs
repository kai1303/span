import assert from 'node:assert/strict'
import test from 'node:test'
import { initialSize, fit, resize } from '../src/design-system/corner/size.ts'

const desktop = { width: 1512, height: 834 }
test('corner popover uses the measured desktop size and stays clear of the launcher', () => {
  assert.deepEqual(fit(initialSize, desktop), { width: 400, height: 600 })
  assert.deepEqual(fit(initialSize, { width: 390, height: 844 }), { width: 374, height: 600 })
  assert.deepEqual(fit(initialSize, { width: 320, height: 320 }), { width: 304, height: 278 })
})

test('top and left edges resize independently and the corner changes both dimensions', () => {
  assert.deepEqual(resize(initialSize, 'top', 10, 240, desktop), { width: 400, height: 360 })
  assert.deepEqual(resize(initialSize, 'left', -40, 70, desktop), { width: 440, height: 600 })
  assert.deepEqual(resize(initialSize, 'corner', -60, 120, desktop), { width: 460, height: 480 })
  assert.deepEqual(resize(initialSize, 'corner', -2000, -2000, desktop), { width: 1472, height: 792 })
  assert.deepEqual(resize(initialSize, 'corner', 2000, 2000, desktop), { width: 320, height: 360 })
})
