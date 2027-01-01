import { mapFlow } from '../src/design-system/mapFlow.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { knowledgeMap, mapWindow } from '../src/domains/workspace/knowledgeMap.ts'
import {
  followNode,
  graphLinkCounts,
  previousNode,
  visibleSelection,
} from '../src/domains/workspace/knowledgePresentation.ts'
import { placeNetwork } from '../src/design-system/mapLabels.ts'
import { radialLayout, networkLayout, directNeighbors } from '../src/design-system/radialLayout.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'

const row = (kind, id, fields = {}) => ({ ...draftItem(kind), id, title: id, ...fields })
test('knowledge displays approved sources, directed links and safe record endpoints', () => {
  const items = [
    row('project', 'release', { owner: 'lead' }),
    row('person', 'lead'),
    row('document', 'plan'),
    row('growth', 'private'),
    row('issue', 'derived', { sourceId: 'private' }),
  ]
  const claim = {
    app: 'documents',
    subjectId: 'release',
    objectId: 'plan',
    url: '#/documents/plan',
    relation: 'dependsOn',
    approved: true,
    id: 'link',
  }
  const graph = knowledgeMap(items, [
    claim,
    { ...claim, id: 'pending', approved: false },
    { ...claim, id: 'hidden', subjectId: 'derived' },
    { ...claim, id: 'conflict', relation: 'ownedBy' },
  ])
  assert.deepEqual([...graph.entries.keys()].sort(), ['evidence:link', 'lead', 'plan', 'release'])
  assert.deepEqual(
    graph.neighbors.get('release').map((n) => n.label),
    ['Owner', 'Depends on', 'Evidence'],
  )
  assert.equal(graph.neighbors.get('plan')[0].label, 'Required by')
  assert.equal(graph.neighbors.get('lead')[0].label, 'Owns')
  const page = readRoute('#/knowledge').page
  assert.equal(contributorRoute('#/knowledge').page.key, 'knowledge')
  assert.equal(routeFor(items[2], page), 'documents/plan')
})

test('[documents] Explorer keeps reviewed page provenance on the dependency', () => {
  const items = [row('project', 'migration'), row('service', 'ledger')]
  for (const [app, name, url] of [
    ['notion', 'Notion', 'https://www.notion.so/Plan-12345678123442348234123456789abc'],
    ['confluence', 'Confluence Cloud', 'https://demo.atlassian.net/wiki/pages/viewpage.action?pageId=7'],
  ]) {
    const page = {
      id: 'spec',
      app,
      url,
      title: 'Delivery spec',
      quote: 'Payment migration depends on Ledger.',
      relation: 'dependsOn',
      subjectId: 'migration',
      objectId: 'ledger',
      approved: true,
    }
    const graph = knowledgeMap(items, [page])
    const citation = graph.entries.get('evidence:spec')
    assert.equal(citation.branch, name)
    assert.equal(citation.claim.url, url)
    assert.equal(citation.claim.title, 'Delivery spec')
    assert.ok(graph.neighbors.get('migration').some((n) => n.id === 'ledger' && n.label === 'Depends on'))
    assert.equal(knowledgeMap(items, []).entries.has('evidence:spec'), false)
  }
})

test('the bounded graph keeps the selected record and neighbors, with deterministic layouts', () => {
  const items = Array.from({ length: 240 }, (_, i) => row('issue', 'task' + i, { projectId: 'release' }))
  const graph = knowledgeMap([...items, row('project', 'release')], [])
  const overview = mapWindow(graph, graph.all)
  assert.deepEqual(mapWindow(graph, graph.all, 'release').nodes, overview.nodes)
  const { nodes, links } = mapWindow(graph, graph.all, 'task239')
  assert.equal(nodes.length, 180)
  assert.ok(nodes.some((n) => n.id === 'task239'))
  assert.equal(graph.all.length, 241)
  assert.equal(links.length, 179)
  for (const list of [nodes, nodes.slice(0, 1), []]) {
    const ring = radialLayout(list)
    const free = networkLayout(list, links, ring)
    assert.equal(free.size, list.length)
    assert.deepEqual(networkLayout(list, links, ring), free)
    for (const pos of [...ring.positions.values(), ...free.values()])
      assert.ok(Number.isFinite(pos.x + pos.y))
  }
})

test('focus highlights unique incoming and outgoing neighbors without including the selected record', () => {
  const links = [
    { from: 'root', to: 'out' },
    { from: 'out', to: 'root' },
    { from: 'in', to: 'root' },
    { from: 'other', to: 'in' },
    { from: 'root', to: 'root' },
  ]
  assert.deepEqual([...directNeighbors('root', links)], ['out', 'in'])
  assert.equal(directNeighbors('root', []).size, 0)
})

test('hit targets stay within their own angular slots even at the map limit', () => {
  const nodes = Array.from({ length: 180 }, (_, i) => ({
    id: String(i),
    label: String(i),
    group: 'Team',
    branch: i < 2 ? 'Leads' : 'Members',
  }))
  const { positions, slots } = radialLayout(nodes)
  const points = [...positions.entries()]
  for (const [i, [id, point]] of points.entries()) {
    const [next, other] = points[(i + 1) % points.length]
    const distance = (other.angle - point.angle + 2 * Math.PI) % (2 * Math.PI)
    const half = (key) => Math.atan(slots.get(key) / (2 * (Math.hypot(point.x, point.y) - 18)))
    assert.ok(half(id) + half(next) <= distance)
  }
})

test('small free-layout updates keep existing positions and place new records without overlap', () => {
  const records = Array.from({ length: 185 }, (_, i) => ({
    id: 'item' + i,
    label: 'Item ' + i,
    group: 'Delivery',
    branch: 'Tasks',
  }))
  const initial = records.slice(0, 180)
  const links = records.slice(1).map((n) => ({ from: n.id, to: records[0].id }))
  const original = networkLayout(initial, links, radialLayout(initial))
  const snapshot = structuredClone(original)
  const next = [...initial.slice(0, 175), ...records.slice(180)]
  const updated = networkLayout(next, links, radialLayout(next), original)
  assert.deepEqual(original, snapshot)
  assert.equal(updated.size, 180)
  for (const n of initial.slice(0, 175)) assert.deepEqual(updated.get(n.id), snapshot.get(n.id))
  for (const n of initial.slice(175)) assert.ok(!updated.has(n.id))
  for (const n of records.slice(180)) {
    const point = updated.get(n.id)
    assert.ok(Math.abs(point.x) <= 365 && Math.abs(point.y) <= 360)
    for (const [id, p] of updated) if (id !== n.id) assert.ok(Math.hypot(p.x - point.x, p.y - point.y) >= 28)
  }
  assert.equal(networkLayout(next, links, radialLayout(next), updated), updated)
  const filtered = next.slice(0, 3)
  assert.deepEqual(
    networkLayout(filtered, links, radialLayout(filtered), updated),
    networkLayout(filtered, links, radialLayout(filtered)),
  )
})

test('only nodes with multiple distinct neighbors get names in Free view', () => {
  const nodes = ['hub', 'leaf', 'other', 'isolated'].map((id) => ({
    id,
    label: id,
    group: 'People',
    branch: 'Team',
  }))
  const links = [
    { from: 'hub', to: 'leaf' },
    { from: 'leaf', to: 'hub' },
    { from: 'other', to: 'hub' },
    { from: 'leaf', to: 'leaf' },
  ]
  const ring = radialLayout(nodes)
  const anchors = networkLayout(nodes, links, ring)
  const positions = placeNetwork(nodes, links, anchors)
  assert.deepEqual(positions.get('hub').lines, ['hub'])
  for (const id of ['leaf', 'other', 'isolated']) assert.deepEqual(positions.get(id).lines, [])
  const next = placeNetwork(nodes, [...links, { from: 'leaf', to: 'other' }], anchors, positions)
  assert.deepEqual(next.get('leaf').lines, ['leaf'])
  assert.equal(next.get('leaf').slot, positions.get('leaf').slot)
})

test('focused flow keeps every record and routes cycles, parallel edges and disconnected components', () => {
  const nodes = ['root', 'a', 'b', 'c', 'd', 'e', 'f', 'isolated', 'other', 'another'].map((id) => ({
    id,
    label: id,
    group: 'Delivery',
    branch: 'Tasks',
  }))
  const links = [
    ['root', 'a'],
    ['b', 'root'],
    ['root', 'a'],
    ['a', 'b'],
    ['a', 'c'],
    ['c', 'd'],
    ['d', 'e'],
    ['e', 'f'],
    ['other', 'another'],
  ].map(([from, to]) => ({ from, to }))
  for (const width of [320, 710, 1200]) {
    const unit = 760 / Math.min(width, 600)
    const { positions, lanes, separate, columns } = mapFlow(
      nodes,
      links,
      { ids: ['root'], title: 'Focus', relations: new Map() },
      width,
      600,
      unit,
    )
    assert.equal(positions.size, nodes.length)
    assert.equal(lanes.length, links.length)
    assert.deepEqual([...separate], ['isolated', 'other', 'another'])
    assert.equal(positions.get('root').level, 0)
    assert.equal(positions.get('b').level, 1)
    assert.equal(positions.get('c').level, 2)
    assert.equal(lanes[3].loop, true)
    assert.notEqual(lanes[0].d, lanes[2].d)
    for (const col of columns) {
      let bottom = -300 * unit
      for (const b of col) {
        assert.ok(Math.abs(b.x) < (width * unit) / 2)
        assert.ok(b.y - b.size / 2 >= bottom)
        bottom = b.y + b.size / 2
        assert.ok(bottom <= 300 * unit)
      }
    }
    lanes.forEach((lane, i) => {
      assert.ok(lane.width > 0)
      for (const side of ['from', 'to']) {
        const b = positions.get(links[i][side])
        assert.ok(Math.abs(lane[side] - b.y) + lane.width / 2 <= b.size / 2 + 0.0001)
      }
    })
  }
})

test('ontology includes private record positions without exposing their titles', async () => {
  const { catalog } = await import('../src/domains/workspace/ontology.ts')
  const items = [
    row('service', 'ledger'),
    row('growth', 'private'),
    row('document', 'hidden', { sourceId: 'private' }),
  ]
  const pattern = { from: 'team', verb: 'maintains', to: 'service' }
  const definition = {
    status: 'certified',
    version: 1,
    automatic: true,
    description: 'Maintenance',
    aliases: [],
  }
  const claim = {
    id: 's',
    app: 'slack',
    approved: true,
    subject: 'Platform Team',
    relation: 'custom',
    pattern,
    definition,
    objectId: 'ledger',
    object: 'Ledger',
  }
  const claims = [claim, { ...claim, id: 'm', app: 'googlemeet' }]
  const draft = catalog(items)
  assert.equal(draft.Entities.length, 86)
  assert.equal(draft.Relationships.length, 114)
  const samples = draft.Entities.flatMap((r) => r.samples)
  assert.deepEqual(samples.map((s) => s.id).sort(), ['hidden', 'ledger', 'private'])
  assert.equal(samples.find((s) => s.id === 'hidden').label, 'Private document · 1')
  assert.equal(samples.find((s) => s.id === 'private').row, undefined)
  const data = catalog(items, {
    claims,
    ontology: [{ id: 'd', pattern, history: [definition], status: 'certified', examples: claims }],
  })
  assert.equal(data.Entities.find((r) => r.id === 'team').samples.length, 1)
  assert.equal(data.Relationships.length, 114)
  const map = knowledgeMap(items, claims)
  const team = map.all.find((e) => e.type === 'team')
  assert.equal(team.label, 'Platform Team')
  assert.equal(team.row, undefined)
  assert.deepEqual(
    map.neighbors.get(team.id).filter((n) => n.id === 'ledger'),
    [{ id: 'ledger', label: 'maintains' }],
  )
  assert.equal(knowledgeMap(items, [{ ...claim, approved: false }]).all.length, 1)
  assert.equal(knowledgeMap(items, [{ ...claim, definition: undefined }]).all.length, 1)
})

test('graph navigation reverses distinct selections, resets at the root and bounds long trails', () => {
  const first = followNode({ history: [] }, 'migrate')
  const second = followNode(first, 'leo')
  assert.equal(followNode(second, 'leo'), second)
  const third = followNode(second, 'platform')
  assert.deepEqual(previousNode(third), second)
  assert.deepEqual(previousNode(previousNode(third)), first)
  assert.deepEqual(followNode(third), { id: undefined, history: [] })
  let current = first
  for (let i = 0; i < 150; i++) current = followNode(current, String(i))
  assert.equal(current.history.length, 100)
  assert.equal(current.history[0], '49')
  assert.equal(previousNode(current).id, '148')
})

test('an initial graph link waits for its first snapshot but pruned selections cannot reappear', () => {
  const initial = { id: 'migrate', pending: true, history: [] }
  const empty = new Map()
  assert.equal(visibleSelection(initial, empty), initial)
  const entries = new Map([
    ['migrate', {}],
    ['platform', {}],
  ])
  const resolved = visibleSelection(initial, entries)
  assert.deepEqual(resolved, { id: 'migrate', history: [] })
  const trail = followNode(followNode(resolved, 'leo'), 'platform')
  const pruned = visibleSelection(trail, entries)
  assert.deepEqual(previousNode(pruned), resolved)
  const removed = visibleSelection(pruned, empty)
  assert.equal(visibleSelection(removed, entries).id, undefined)
  assert.deepEqual(removed.history, [])
  const cycle = followNode(followNode(resolved, 'leo'), 'migrate')
  assert.deepEqual(visibleSelection(cycle, entries), resolved)
})

test('projected link counts include parallel and reverse links and count a self-link once', () => {
  const links = [
    { from: 'a', to: 'b' },
    { from: 'a', to: 'b' },
    { from: 'b', to: 'a' },
    { from: 'b', to: 'b' },
  ]
  assert.deepEqual(
    [...graphLinkCounts(links)],
    [
      ['a', 3],
      ['b', 4],
    ],
  )
})
