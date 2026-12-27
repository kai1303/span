import test from 'node:test'
import assert from 'node:assert/strict'
import { home, rotate, zoomAt } from '../src/design-system/home/scene/camera.ts'
import { projectPlot } from '../src/design-system/spatial/project.ts'
import { bars, ring } from '../src/design-system/spatial/distribution.ts'
import { area } from '../src/design-system/spatial/area.ts'
import { tree } from '../src/design-system/spatial/tree.ts'
import { network } from '../src/design-system/spatial/network.ts'
import { dependencyGraph } from '../src/domains/delivery/risks/dependencyGraph.ts'

const size = { width: 420, height: 228 }
const values = [
  { id: 'a', label: 'Platform', value: 30 },
  { id: 'b', label: 'Mobile', value: 70 },
]
const stacked = {
  data: [
    { label: 'W1', values: { a: 7, b: 3 } },
    { label: 'W2', values: { a: 2 } },
  ],
  series: values.map((i) => ({ key: i.id, label: i.label })),
}
const series = values.map(({ id, label, value }) => ({
  id,
  label,
  points: [
    { x: 1, y: value },
    { x: 2, y: null },
    { x: 3, y: value + 1 },
  ],
}))
const links = [
  { from: 'a', to: 'b' },
  { from: 'b', to: 'c' },
]
const graph = network([...values, { id: 'c', label: 'API' }], links)
const plots = [bars(stacked), ring({ data: values }), area({ series }), graph, tree(values)]
test('all five projections stay finite at phone width, on rotation and at maximum zoom', () => {
  for (const plot of plots) {
    for (const yaw of [0, 1, 2, 3, 4, 5, 6]) {
      const frame = { width: 300, height: 180 }
      const pose = rotate({ ...home, yaw }, 0, 50)
      const draw = projectPlot(plot, pose, frame)
      const zoomed = projectPlot(plot, zoomAt(pose, 9, { x: 0, y: 0 }, frame), frame)
      assert.equal(zoomed.zoom, 3.5)
      assert.equal(draw.shapes.length, plot.items.length)
      for (const shape of [...draw.shapes, ...zoomed.shapes]) {
        assert.ok(Number.isFinite(shape.x + shape.y))
        for (const face of shape.faces) assert.doesNotMatch(face.points, /NaN|Infinity/)
      }
    }
  }
})
test('detail contains just the selected stack, slice, series, neighbors or allocation', () => {
  const counts = plots.map((p) => projectPlot(p, home, size, p.items[0]).shapes.length)
  assert.deepEqual(counts, [2, 1, 1, 2, 1])
  for (const p of plots) {
    const detail = projectPlot(p, home, size, p.items[0])
    if (p.kind === 'area') {
      assert.equal(detail.shapes[0].item.id, p.items[0].id)
      continue
    }
    assert.deepEqual(detail.lines, [])
    assert.deepEqual(detail.marks, [])
  }
})
test('stack totals preserve missing values and explicit record actions use the source bucket and series', () => {
  let opened
  const model = bars({
    ...stacked,
    onSelect: (i, key) => {
      opened = [i, key]
    },
  })
  assert.equal(model.summary, '12 total')
  assert.equal(model.items.length, 3)
  assert.equal(opened, undefined)
  model.items[1].open()
  assert.deepEqual(opened, [0, 'b'])
})
test('area sheets split at missing values and preserve signed readings and target units', () => {
  const chart = area({ series, goal: 40, formatValue: (n) => n + 'm' })
  assert.equal(chart.summary, 'Target 40m')
  assert.equal(chart.items[0].faces.length, 10)
  assert.deepEqual(chart.items[0].rows, ['3 · 31m', '1 · 30m'])
  const negative = area({ series: [{ id: 'n', label: 'N', points: [{ x: 0, y: -2 }] }] })
  assert.equal(negative.items[0].value, '-2')
})
test('empty, zero and invalid shares produce no invented geometry', () => {
  const empty = [...values.map((v) => ({ ...v, value: 0 })), { ...values[0], value: NaN }]
  for (const p of [
    ring({ data: empty }),
    tree(empty),
    area({ series: [] }),
    network([], links),
    bars({ ...stacked, data: [] }),
  ])
    assert.equal(p.items.length, 0)
  assert.equal(tree(values, ' USD').summary, '100 USD total')
  assert.equal(ring({ data: values }).items[0].note, '30% of 100')
})
test('dependency edges preserve direction, shared endpoints, parallel records and external sources', () => {
  const upstream = { kind: 'project', id: 'p' },
    project = { kind: 'project', id: 'q' }
  const rows = [
    { dependency: true, item: { id: 'one' }, upstream, project },
    { dependency: true, item: { id: 'two' }, upstream, project },
    { dependency: true, item: { id: 'external' }, project },
    { dependency: false, item: { id: 'risk' }, project },
  ]
  const data = dependencyGraph(rows)
  assert.deepEqual(data.projects, [upstream, project])
  assert.deepEqual(
    data.edges.map((e) => [e.from, e.to]),
    [
      ['p', 'one'],
      ['one', 'q'],
      ['p', 'two'],
      ['two', 'q'],
      ['external', 'q'],
    ],
  )
  assert.equal(graph.items.find((i) => i.id === 'b').rows.length, 2)
})

test('stacked bars share a level baseline and label each nonempty total at rest', () => {
  const plot = bars({ ...stacked, data: [...stacked.data, { label: 'W3', values: {} }, stacked.data[0]] })
  for (const width of [290, 640]) {
    const view = projectPlot(plot, home, { width, height: 180 })
    const ticks = view.marks.filter((m) => !m.total)
    const totals = view.marks.filter((m) => m.total)
    assert.deepEqual(
      totals.map((m) => m.label),
      ['10', '2', '10'],
    )
    assert.equal(ticks.length, 4)
    assert.ok(ticks.every((tick) => Math.abs(tick.y - ticks[0].y) < 0.01))
    assert.ok(Math.abs(totals[0].y - totals[2].y) < 0.01)
    assert.ok(totals[0].y < totals[1].y)
    assert.ok(totals[0].y >= 18 && ticks[0].y < 162)
  }
})

test('stack navigation keeps categories together and detail labels only describe the selected category', () => {
  const plot = bars({
    ...stacked,
    data: Array.from({ length: 12 }, (_, i) => ({ label: 'Week ' + i, values: { a: 2, b: 8 } })),
  })
  const view = projectPlot(plot, home, size)
  assert.deepEqual(
    view.shapes.map((shape) => shape.item.id),
    plot.items.map((item) => item.id),
  )
  assert.deepEqual(view.stackLabels, [])
  assert.equal(view.shapes[0].faces.length, 2)
  assert.equal(view.shapes[1].faces.length, 3)
  const detail = projectPlot(plot, rotate(home, 180, -60), size, plot.items[2])
  assert.deepEqual(
    detail.stackLabels.map(({ item }) => item.id),
    [plot.items[3].id, plot.items[2].id],
  )
  assert.ok(detail.stackLabels[0].y < detail.stackLabels[1].y)
  assert.ok(detail.shapes.every((shape) => shape.faces.length === 3))
})

test('area series share a level time axis and separate on rotation', () => {
  const points = [
    { x: 1, y: 5 },
    { x: 2, y: 5 },
  ]
  const plot = area({ series: series.map((s) => ({ ...s, points })) })
  const view = projectPlot(plot, home, size)
  assert.ok(Math.abs(view.marks[0].y - view.marks[1].y) < 0.01)
  assert.ok(Math.abs(view.shapes[0].x - view.shapes[1].x) < 0.01)
  assert.ok(Math.abs(view.shapes[0].y - view.shapes[1].y) < 0.01)
  const rotated = projectPlot(plot, rotate(home, 65, 0), size)
  assert.ok(Math.abs(rotated.shapes[0].x - rotated.shapes[1].x) > 5)
})

test('area axes show small changes near a goal and preserve the scale in detail', () => {
  const line = area({
    series: [
      {
        id: 'success',
        label: 'Rate',
        points: [
          { x: 1, y: 97 },
          { x: 2, y: 99.2 },
        ],
      },
    ],
    goal: 99,
    formatValue: (n) => n + '%',
  })
  const view = projectPlot(line, home, size)
  const detail = projectPlot(line, home, size, line.items[0])
  assert.ok(view.lines.some((l) => l.label === '100%'))
  assert.ok(view.lines.some((l) => l.label === '97%'))
  assert.deepEqual(detail.lines, view.lines)
  assert.deepEqual(detail.marks, view.marks)
  assert.ok(view.shapes[0].readings[0].y - view.shapes[0].readings[1].y > 60)
})

test('treemap top faces preserve the allocation ratios in both modes', () => {
  const model = tree(values, ' USD')
  for (const flat of [true, false]) {
    const view = projectPlot(model, home, size, undefined, flat)
    const areas = view.shapes.map((shape) => {
      const points = shape.faces
        .find((f) => f.tone === 1)
        .points.split(' ')
        .map((p) => p.split(',').map(Number))
      const area = Math.abs(
        (points[1][0] - points[0][0]) * (points[3][1] - points[0][1]) -
          (points[1][1] - points[0][1]) * (points[3][0] - points[0][0]),
      )
      assert.ok(shape.tile.width > 80 && shape.tile.height >= 32)
      assert.ok(Math.abs(points[1][1] - points[0][1]) < 0.01)
      return { area, share: shape.item.id === 'a' ? 0.3 : 0.7 }
    })
    const sum = areas.reduce((s, row) => s + row.area, 0)
    for (const row of areas) assert.ok(Math.abs(row.area / sum - row.share) < 0.001)
    assert.ok(sum > size.width * size.height * 0.65)
  }
})

test('treemap inspection resets a rotated camera and keeps the selected amount and share', () => {
  const model = tree(values, ' USD')
  const selected = model.items[0]
  const inspect = projectPlot(model, rotate(home, 120, 18), size, selected)
  assert.deepEqual(inspect.shapes, projectPlot(model, home, size, selected).shapes)
  assert.equal(inspect.shapes[0].item.value, '70 USD')
  assert.equal(inspect.shapes[0].item.share, '70%')
})
