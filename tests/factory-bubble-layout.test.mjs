import test from 'node:test'
import assert from 'node:assert/strict'
import { bubbleLayout, bubbleAxes } from '../src/design-system/home/bubbleLayout.ts'

test('bubble position compares tokens and pass rate, with area proportional to time', () => {
  const {
    points: [fast, slow],
    yTicks,
  } = bubbleLayout(
    [
      { x: 12000, y: 97, size: 4000, label: 'Fast' },
      { x: 24000, y: 90, size: 16000, label: 'Slow' },
    ],
    800,
    true,
  )
  assert.ok(fast.x < slow.x && fast.y < slow.y)
  assert.equal(slow.r, fast.r * 2)
  assert.equal(yTicks[0].value, 100)
})
test('direct labels fit narrow charts and stay separate at coincident coordinates', () => {
  for (const width of [224, 308, 620, 960]) {
    const data = Array.from({ length: 6 }, (_, i) => ({
      x: 100,
      y: 100,
      size: 120,
      label: 'Model ' + i + ' · medium',
    }))
    const { points, height } = bubbleLayout(data, width, true)
    for (const [i, { box, x, y }] of points.entries()) {
      assert.equal(x, points[0].x)
      assert.equal(y, points[0].y)
      assert.ok(box.left >= 0 && box.left + box.width <= width + 0.01 && box.top + box.height <= height)
      for (const { box: b } of points.slice(0, i))
        assert.ok(
          b.left + b.width <= box.left ||
            box.left + box.width <= b.left ||
            b.top + b.height <= box.top ||
            box.top + box.height <= b.top,
        )
    }
  }
})

test('bubble values show exact tokens and fit inside both ends of the axis', () => {
  const data = [
    { x: 0, y: 100, size: 12, label: 'Zero' },
    { x: 1168917, y: 92.3, size: 34, label: 'High' },
  ]
  for (const width of [224, 320, 960]) {
    const layout = bubbleLayout(data, width, true, 132)
    for (const [i, point] of data.entries()) {
      const values = bubbleAxes(layout, point, i, width, true)
      assert.equal(values.xValue, i ? '1,168,917' : '0')
      assert.equal(values.yValue, i ? '92.3%' : '100%')
      assert.ok(values.center >= values.xWidth / 2 && values.center + values.xWidth / 2 <= width)
      assert.equal(values.y, layout.points[i].y)
    }
  }
})
