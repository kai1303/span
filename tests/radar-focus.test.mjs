import test from 'node:test'
import assert from 'node:assert/strict'
import { radarFocus, nextAxis, nextSeries } from '../src/design-system/radarFocus.ts'

test('a pinned skill keeps the same reading as the evidence during pointer and focus changes', () => {
  const pinned = radarFocus({ preview: 0 }, { type: 'toggle', axis: 0 })
  assert.equal(pinned.pinned, 0)
  for (const type of ['hover', 'leave', 'focus', 'blur'])
    assert.equal(radarFocus(pinned, { type, axis: 7 }), pinned)
  assert.equal(radarFocus(pinned, { type: 'toggle', axis: 9 }).pinned, 9)
  assert.deepEqual(radarFocus(pinned, { type: 'toggle', axis: 0 }), {})
  assert.deepEqual(radarFocus(pinned, { type: 'clear' }), {})
})

test('pointer exit never clears a newer keyboard preview and blur leaves pointer previews alone', () => {
  const focus = radarFocus({ preview: 5 }, { type: 'focus', axis: 3 })
  assert.equal(radarFocus(focus, { type: 'leave' }).preview, 3)
  assert.deepEqual(radarFocus(focus, { type: 'blur' }), {})
  const hover = radarFocus(focus, { type: 'hover', axis: 1 })
  assert.equal(radarFocus(hover, { type: 'blur' }).preview, 1)
  assert.deepEqual(radarFocus(hover, { type: 'leave' }), {})
})
test('arrows preview other skills without replacing pinned evidence', () => {
  assert.equal(nextAxis('ArrowLeft', 0, 10), 9)
  assert.equal(nextAxis('ArrowDown', 9, 10), 0)
  assert.equal(nextAxis('Home', 6, 10), 0)
  assert.equal(nextAxis('End', 6, 10), 9)
  assert.equal(nextAxis('Tab', 6, 10), undefined)
  const preview = radarFocus({ pinned: 7 }, { type: 'move', axis: 8 })
  assert.equal(preview.pinned, 7)
  assert.equal(preview.preview, 8)
  assert.deepEqual(radarFocus(preview, { type: 'hover', axis: 3 }), { pinned: 7 })
  assert.deepEqual(radarFocus(preview, { type: 'blur' }), { pinned: 7 })
  assert.deepEqual(radarFocus(preview, { type: 'toggle', axis: 8 }), { pinned: 8 })
  assert.equal(radarFocus({ preview: 7 }, { type: 'move', axis: 8 }).preview, 8)
})

test('up and down cycle through visible series, independent of competency', () => {
  const visible = ['Self', 'Target']
  assert.equal(nextSeries('ArrowDown', undefined, visible), 'Self')
  assert.equal(nextSeries('ArrowUp', undefined, visible), 'Target')
  assert.equal(nextSeries('ArrowDown', 'Self', visible), 'Target')
  assert.equal(nextSeries('ArrowDown', 'Target', visible), 'Self')
  assert.equal(nextSeries('ArrowUp', 'Target', ['Target']), 'Target')
  assert.equal(nextSeries('ArrowLeft', 'Self', visible), undefined)
})

test('coincident markers stay distinct and only the emphasized series gains weight', async () => {
  const { markerRadius, seriesStyle } = await import('../src/design-system/radarSeries.ts')
  const series = [
    { label: 'Self', values: [4, 3, undefined] },
    { label: 'Manager', values: [4, 4, 3] },
    { label: 'Target', values: [4, 5, 3], dashed: true },
  ]
  for (const active of [true, false]) {
    const rings = series.map((_, i) => markerRadius(series, i, 0, active))
    assert.ok(rings[0] > rings[1] && rings[1] > rings[2])
    assert.equal(markerRadius(series, 0, 1, active), markerRadius(series, 1, 1, active))
    assert.equal(markerRadius(series, 0, 2, active), 0)
  }
  assert.equal(seriesStyle(series[0], 'Manager').opacity, 0.25)
  assert.ok(seriesStyle(series[1], 'Manager').fillOpacity > seriesStyle(series[1]).fillOpacity)
  assert.ok(seriesStyle(series[1], 'Manager').strokeWidth > seriesStyle(series[1]).strokeWidth)
})

test('wheel hover previews another segment without losing pinned evidence', () => {
  const pinned = { pinned: 5 }
  const preview = radarFocus(pinned, { type: 'preview', axis: 7 })
  assert.deepEqual(preview, { pinned: 5, preview: 7 })
  assert.deepEqual(radarFocus(preview, { type: 'leave' }), pinned)
  assert.deepEqual(radarFocus(preview, { type: 'toggle', axis: 7 }), { pinned: 7 })
})
