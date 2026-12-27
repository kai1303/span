import test from 'node:test'
import assert from 'node:assert/strict'
import { heatGrid, nextIndex, tilePaths } from '../src/design-system/home/isometric.ts'
import { home, project, rotate, zoomAt } from '../src/design-system/home/scene/camera.ts'

test('calendar keeps leap days, sums duplicate activity and leaves empty days flat', () => {
  const values = [2, 3, -4, NaN, Infinity].map((value) => ({ date: '2024-02-29', value }))
  const a = heatGrid([...values, { date: '2024-03-05', value: 100 }], '2024-02-28', '2024-03-04', '3D')
  assert.deepEqual(
    a.days.map((d) => d.value),
    [0, 5, 0, 0, 0, 0],
  )
  assert.equal(a.days[1].level, 4)
  assert.equal(a.days[1].date, '2024-02-29')
  assert.equal(a.weeks, 2)
  assert.equal(a.days[5].x, a.pos(1, 0).x)
  assert.ok(a.days[1].height > a.days[0].height)
  assert.doesNotMatch(tilePaths(a, a.days[1].height).top, /NaN|Infinity/)
})
test('validates day keys, date order and the full-year boundary', () => {
  assert.equal(heatGrid([], '2026-02-29', '2026-03-01', '3D'), undefined)
  assert.equal(heatGrid([], '2026-01-02', '2026-01-01', '3D'), undefined)
  assert.equal(heatGrid([], '2024-01-01', '2025-01-01', '3D'), undefined)
  const grid = heatGrid([], '2024-01-01', '2024-12-31', '2D')
  assert.equal(grid.days.length, 366)
  assert.ok(grid.days.every((d) => d.height === 0 && d.level === 0))
})
test('roving focus moves by week, day or boundary', () => {
  assert.equal(nextIndex('ArrowRight', 1, 12), 8)
  assert.equal(nextIndex('ArrowUp', 0, 12), 0)
  assert.equal(nextIndex('ArrowDown', 10, 12), 11)
  assert.equal(nextIndex('ArrowLeft', 10, 12), 3)
  assert.equal(nextIndex('Home', 10, 12), 0)
  assert.equal(nextIndex('End', 0, 12), 11)
  assert.equal(nextIndex('Tab', 1, 12), undefined)
})

const size = { width: 680, height: 254 }
const range = heatGrid([{ date: '2026-12-23', value: 4 }], '2026-10-04', '2026-12-26', '3D')
test('orbit keeps every column on the stage and ordered back to front across all quadrants', () => {
  for (const yaw of [0, 0.42, Math.PI / 2, 2.66, Math.PI, -2, -0.39, Math.PI * 2]) {
    for (const frame of [size, { width: 316, height: 222 }]) {
      const scene = project(range, frame, { ...home, yaw })
      assert.equal(scene.tiles.length, 84)
      assert.ok(
        scene.tiles.every(
          (t) => t.center.x > 0 && t.center.x < frame.width && t.top - t.h >= 0 && t.center.y < frame.height,
        ),
      )
      assert.ok(scene.tiles.every((t, i) => !i || scene.tiles[i - 1].center.depth <= t.center.depth))
      assert.doesNotMatch(tilePaths(scene.faces, 40).top, /NaN|Infinity/)
    }
  }
  assert.ok(rotate(home, 240, 0).yaw > home.yaw)
  assert.ok(rotate(home, 0, 1500).tilt > 0)
  assert.ok(rotate(home, 0, -1500).tilt < Math.PI / 2)
})
test('wheel zoom anchors the pointed tile, clamps, and clears translation on return', () => {
  const target = project(range, size, home).tiles[25]
  const point = { x: target.center.x - size.width / 2, y: target.center.y - size.height / 2 }
  const zoom = zoomAt(home, 2, point, size)
  const result = project(range, size, zoom).tiles[25]
  assert.ok(Math.abs(target.center.x - result.center.x) < 0.001)
  assert.ok(Math.abs(target.center.y - result.center.y) < 0.001)
  assert.equal(zoomAt(zoom, 100, point, size).zoom, 3.5)
  const reset = zoomAt(zoom, 0.001, point, size)
  assert.equal(Math.abs(reset.x) + Math.abs(reset.y), 0)
  assert.equal(reset.zoom, 1)
})
test('inspection centers the selected day beside the labels, with the original position at zero progress', () => {
  const focus = range.days[82]
  const position = (t) => project(range, size, home, focus, t).tiles.find((d) => d.date === focus.date)
  assert.deepEqual(
    position(0).center,
    project(range, size, home).tiles.find((d) => d.date === focus.date).center,
  )
  assert.ok(position(1).h > position(0).h)
  assert.ok(Math.abs(position(1).center.x - size.width * 0.29) < 0.01)
})
