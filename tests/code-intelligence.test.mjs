import test from 'node:test'
import assert from 'node:assert/strict'
import { codeLink, changeImpact } from '../src/domains/workspace/code/graph.ts'
import {
  codeModel,
  selection,
  destination,
  matching,
  trace,
  project,
} from '../src/domains/workspace/code/projection.ts'
import { demoCode } from '../src/domains/workspace/code/sample.ts'
import { readRoute, commandDestinations } from '../src/shell/navigation.ts'
import { contributorRoute, contributorLinks } from '../src/shell/contributorNavigation.ts'

test('catalog and code links preserve checkout and file identity across roles', () => {
  const link = codeLink('demo', 'src/A #1 + &.ts')
  for (const route of [readRoute, contributorRoute]) {
    assert.equal(route('#/extensions?view=installed').page.extensionQuery, 'view=installed')
    const page = route(link).page
    assert.equal(page.key, 'code-intelligence')
    assert.deepEqual(Object.fromEntries(new URLSearchParams(page.extensionQuery)), {
      repo: 'demo',
      file: 'src/A #1 + &.ts',
    })
  }
  assert.ok(commandDestinations.some((d) => d.key === 'extensions'))
  assert.equal(
    contributorLinks('Extensions').some((l) => l.path === 'infrastructure'),
    false,
  )
})
test('impact skips cycles and duplicate paths, keeping the shortest route', () => {
  const incoming = new Map([
    ['a', ['b', 'c']],
    ['b', ['d']],
    ['c', ['d']],
    ['d', ['a', 'e']],
  ])
  assert.deepEqual(changeImpact(incoming, 'a'), [
    { path: 'b', distance: 1, via: 'a' },
    { path: 'c', distance: 1, via: 'a' },
    { path: 'd', distance: 2, via: 'b' },
    { path: 'e', distance: 3, via: 'd' },
  ])
  assert.deepEqual(changeImpact(incoming, 'orphan'), [])
})
test('module, file and symbol scopes follow imports, owners and deep links', () => {
  const graph = codeModel(demoCode)
  const [orders] = matching(graph, { level: 'Modules' }, 'src/orders')
  assert.ok(orders.targets.includes('module:src/payments'))
  const files = matching(graph, { level: 'Files', scope: orders.id }, '@orders')
  assert.equal(files.length, 4)
  const checkout = files.find((f) => f.name === 'checkout.ts')
  const [submit] = matching(graph, { level: 'Symbols', scope: checkout.id }, ' SUBMITorder')
  assert.equal(submit.symbol.line, 42)
  const target = { level: 'Symbols', scope: checkout.id, id: submit.id }
  const query = new URLSearchParams(destination('demo', target).split('?')[1])
  assert.deepEqual(selection(graph, query), target)
  const map = project(graph, [submit], submit, trace(graph, submit), false)
  assert.ok(map.nodes.some((n) => n.label === 'chargeCard'))
  assert.equal(map.emphasis.links.size, 8)
})
test('impact highlights callers and related tests without tracing into callees', () => {
  const graph = codeModel(demoCode)
  const [card] = matching(graph, { level: 'Symbols' }, 'chargeCard')
  const connections = trace(graph, card)
  const affected = Object.fromEntries(
    connections.affected.map((a) => [graph.entries.get(a.path).name, a.distance]),
  )
  assert.deepEqual(affected, {
    submitOrder: 1,
    paymentTest: 1,
    retryOrder: 2,
    checkoutTest: 2,
    postOrder: 2,
    retryJob: 3,
  })
  const map = project(graph, graph.layers.Symbols, card, connections, true)
  assert.equal(map.emphasis.links.size, 6)
  assert.ok(!map.emphasis.ids.has(graph.layers.Symbols.find((row) => row.name === 'getToken').id))
})
test('a capped graph preserves the selected node, impact depth and duplicate names across files', () => {
  const files = Array.from({ length: 100 }, (_, id) => ({
    ...demoCode.files[0],
    path: 'lib/' + id + '.ts',
    imports: [],
    symbols: [{ ...demoCode.files[0].symbols[0], id, calls: [(id + 1) % 100] }],
  }))
  const graph = codeModel({ ...demoCode, files })
  assert.equal(graph.initial, 'Modules')
  const rows = matching(graph, { level: 'Symbols' }, 'submitOrder')
  assert.equal(rows.length, 100)
  const last = rows.at(-1)
  const connections = trace(graph, last)
  assert.equal(connections.affected.at(-1).distance, 99)
  const map = project(graph, rows, last, connections, true)
  assert.equal(map.total, 100)
  assert.equal(map.nodes.length, 60)
  assert.equal(map.nodes[0].id, last.id)
  assert.equal(new Set(map.nodes.map((n) => n.label)).size, 60)
  assert.equal(map.emphasis.links.size, 59)
})

test('the graph opens with named modules and lets a module drill directly into symbols', () => {
  const model = codeModel(demoCode)
  assert.equal(selection(model, new URLSearchParams()).level, 'Modules')
  const [orders] = matching(model, { level: 'Modules' }, '@orders')
  assert.equal(orders.name, 'Orders')
  const rows = matching(model, { level: 'Symbols', scope: orders.id }, '')
  assert.deepEqual(
    rows.map((row) => row.name),
    ['submitOrder', 'retryOrder', 'cancelOrder', 'listOrders'],
  )
  const graph = project(model, model.layers.Modules, orders, trace(model, orders), false)
  assert.ok(graph.nodes.some((node) => node.label === 'Payments'))
  assert.ok(graph.nodes.every((node) => ![node.group, node.label, node.branch].join('').includes('/')))
  assert.equal(matching(model, { level: 'Modules' }, 'src/orders/checkout.ts')[0].id, orders.id)
})
test('module boundaries roll up nested folders and distinguish equally named packages', () => {
  const paths = [
    'apps/store/src/domains/billing/ports/pay.ts',
    'apps/store/src/domains/billing/services/charge.ts',
    'apps/admin/src/domains/billing/ports/pay.ts',
  ]
  const files = paths.map((path, i) => ({
    ...demoCode.files[0],
    path,
    symbols: [],
    imports: paths.slice(i + 1),
  }))
  const model = codeModel({ ...demoCode, files })
  const [store, admin] = model.layers.Modules
  assert.equal(model.layers.Modules.length, 2)
  assert.equal(store.name, 'Store Billing')
  assert.equal(admin.name, 'Admin Billing')
  assert.deepEqual(store.targets, [admin.id])
  assert.deepEqual(model.incoming.get(admin.id), [store.id])
})

test('module dependencies include resolved cross-module calls without an import edge', () => {
  const files = demoCode.files.map((file) => ({ ...file, imports: [] }))
  const graph = codeModel({ ...demoCode, files })
  const orders = graph.layers.Modules.find((entry) => entry.name === 'Orders')
  const map = project(graph, graph.layers.Modules, orders, trace(graph, orders), false)
  assert.equal(orders.targets.length, 3)
  assert.ok(orders.targets.includes('module:src/payments'))
  assert.ok(map.links.every((link) => link.labels[0] === 'Depends on'))
  assert.ok(map.nodes.every((node) => node.branch !== node.label))
})

test('a busy symbol keeps its source call targets in the capped graph', () => {
  const files = Array.from({ length: 80 }, (_, id) => ({
    ...demoCode.files[0],
    path: id + '.ts',
    imports: [],
    symbols: [{ ...demoCode.files[0].symbols[0], id, calls: id === 0 ? [79] : id === 79 ? [] : [0] }],
  }))
  const model = codeModel({ ...demoCode, files })
  const focus = model.layers.Symbols[0]
  const graph = project(model, [focus], focus, trace(model, focus), false)
  assert.equal(graph.nodes.length, 60)
  assert.ok(graph.nodes.some((node) => node.id === model.layers.Symbols[79].id))
})
