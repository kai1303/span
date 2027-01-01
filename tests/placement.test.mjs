import { test } from 'node:test'
import assert from 'node:assert/strict'
import { positionLayer } from '../src/design-system/placement.ts'
const screen = { width: 390, height: 844 }
const box = { left: 198, right: 373, top: 153, bottom: 185 }
const panel = { width: 175, height: 210 }
test('side hints stay beside the icon and flip at the viewport edge', () => {
  const hint = { width: 100, height: 28 }
  assert.deepEqual(positionLayer('tooltip-side', box, hint, screen), { x: 90, y: 155 })
  assert.deepEqual(positionLayer('tooltip-side', { ...box, left: 16, right: 54 }, hint, screen), {
    x: 62,
    y: 155,
  })
})
test('context menus fit the viewport and submenus switch sides', () => {
  assert.deepEqual(positionLayer({ x: 386, y: 836 }, box, panel, screen), { x: 207, y: 626 })
  assert.deepEqual(positionLayer('submenu', box, panel, screen), { x: 19, y: 110 })
  assert.deepEqual(positionLayer('submenu', box, panel, { ...screen, width: 900 }), { x: 377, y: 110 })
})
test('popover aligns to its trigger and flips above near the bottom', () => {
  assert.deepEqual(positionLayer('end', box, { width: 331, height: 342 }, screen), { x: 42, y: 189 })
  assert.deepEqual(positionLayer('start', { ...box, top: 780, bottom: 808 }, panel, screen), {
    x: 198,
    y: 566,
  })
  assert.deepEqual(positionLayer('tooltip', box, { width: 100, height: 28 }, screen), { x: 235.5, y: 193 })
})

test('graph previews prefer the outside margin and avoid covering a dot on narrow screens', () => {
  const dot = { left: 350, right: 370, top: 180, bottom: 200 }
  const wide = { width: 1000, height: 800 }
  assert.equal(positionLayer('tooltip-outside', dot, panel, wide).x, 165)
  assert.equal(positionLayer('tooltip-outside', { ...dot, left: 700, right: 720 }, panel, wide).x, 730)
  const middle = { ...dot, left: 184, right: 204 }
  assert.equal(positionLayer('tooltip-outside', middle, { ...panel, width: 278 }, screen).y, 208)
})
