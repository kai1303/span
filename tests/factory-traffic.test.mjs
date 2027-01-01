import test from 'node:test'
import assert from 'node:assert/strict'
import { modelTraffic, trafficOrder, trafficMeasures } from '../src/domains/factory/modelTraffic.ts'
import {
  matchesTraffic,
  traceTraffic,
  trafficLayout,
  trafficRibbons,
  ribbonTrace,
} from '../src/design-system/home/traffic.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { period } from '../src/domains/factory/metrics.ts'

const call = (visit, extra = {}) => ({
  role: 'coding',
  model: 'Astra',
  effort: 'high',
  tokens: 30,
  complete: true,
  visit,
  ...extra,
})
const visit = { role: 'coding', elapsedMs: 1000 }
const sample = {
  stage: 'failed',
  turns: [visit, visit, visit, { ...visit, automated: true }],
  repairs: [],
  usage: [call(0), call(0), call(1), call(1, { model: 'Luna' }), call(null, { complete: false })],
}
const sum = (routes) => routes.reduce((total, r) => total + r.weight, 0)

test('traffic separates calls, complete tokens and elapsed work without duplicating shared clocks', () => {
  const time = modelTraffic([sample], 'Time')
  assert.equal(time.mixed, 1000)
  assert.equal(time.unlinked, 1)
  assert.equal(time.missing, 1)
  assert.equal(sum(time.routes), 1000)
  assert.deepEqual(time.routes[0].steps, ['Coding', 'Astra', 'High', 'Failed'])
  assert.equal(sum(modelTraffic([sample], 'Calls').routes), 5)
  assert.equal(sum(modelTraffic([sample], 'Tokens').routes), 120)
})

test('a pinned path conserves its totals in every column and link across all measures', () => {
  const now = new Date(2026, 11, 31, 12).getTime()
  const rows = period(exampleMetrics(now, []), now, 90, 'all')
  for (const measure of trafficMeasures) {
    const { routes } = modelTraffic(rows, measure)
    let pins = traceTraffic(routes, {}, 0, ['Coding', 'Astra 6.3'])
    pins = traceTraffic(routes, pins, 2, ['High', 'Recovered'])
    const matched = routes.filter((r) => matchesTraffic(r, pins))
    assert.ok(matched.length > 0)
    assert.ok(matched.every((r) => r.steps.join('/') === 'Coding/Astra 6.3/High/Recovered'))
    const layout = trafficLayout(routes, pins, trafficOrder)
    const chart = trafficRibbons(routes, trafficOrder, {})
    const trace = ribbonTrace({ routes, pins, format: String })
    for (const marks of [...chart.stages, ...chart.bands]) {
      assert.equal(
        marks.reduce((sum, mark) => sum + Number(trace.value(mark)), 0),
        sum(matched),
      )
      assert.equal(marks.filter((mark) => trace.connected(mark.ids)).length, 1)
    }
    for (const column of chart.stages) {
      const height = column.reduce((sum, mark) => sum + mark.size, 0)
      for (const mark of column) {
        const amount = sum(mark.ids.map((id) => routes[+id]))
        assert.ok(Math.abs(mark.size / height - amount / sum(routes)) < 1e-8)
        if (mark.column > 0) assert.ok(Math.abs(mark.size - mark.incoming) < 1e-8)
        if (mark.column < 3) assert.ok(Math.abs(mark.size - mark.outgoing) < 1e-8)
      }
    }
    for (const column of [...layout.nodes, ...layout.links]) {
      assert.equal(
        column.reduce((total, n) => total + n.value, 0),
        sum(matched),
      )
    }
    assert.deepEqual(traceTraffic(routes, pins, 0, ['Coding', 'Astra 6.3']), { 2: 'High', 3: 'Recovered' })
    assert.deepEqual(traceTraffic(routes, pins, 0, ['Intake', 'Luna 5.6']), { 0: 'Intake', 1: 'Luna 5.6' })
  }
})

test('route previews describe exactly the highlighted measurements without disturbing pinned totals', () => {
  const routes = [
    { steps: ['Coding', 'A', 'High', 'Passed'], weight: 7 },
    { steps: ['Coding', 'B', 'High', 'Failed'], weight: 3 },
    { steps: ['Review', 'B', 'High', 'Passed'], weight: 5 },
  ]
  const chart = trafficRibbons(routes, trafficOrder, {})
  const pins = { 0: 'Coding' }
  const b = chart.stages[1].find((m) => m.label === 'B')
  const trace = ribbonTrace({ routes, pins, format: String }, b)
  assert.deepEqual(trace.previewIds(), ['1'])
  assert.equal(trace.hint, '3')
  const other = ribbonTrace(
    { routes, pins, format: String },
    chart.stages[0].find((m) => m.label === 'Review'),
  )
  assert.deepEqual(other.previewIds(), ['2'])
  assert.equal(other.value(b), '3')
  assert.deepEqual(pins, { 0: 'Coding' })
})
