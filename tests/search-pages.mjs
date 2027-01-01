import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { createHash } from 'node:crypto'

const url = 'http://127.0.0.1:5188/api/v1/workspaces/example'
const post = (path, body, revision, method = 'POST') =>
  fetch(url + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(revision == null ? {} : { 'If-Match': '"' + revision + '"' }),
    },
    body: body && JSON.stringify(body),
  })
const timings = {}
async function page(options = {}, kind = 'pages') {
  const start = performance.now()
  const res = await post('/search', { q: 'zeppelin', ...options })
  const result = await res.json()
  ;(timings[kind] ??= []).push(performance.now() - start)
  assert.equal(res.status, 200, JSON.stringify(result).slice(0, 190))
  assert.equal(
    result.hits.length,
    Math.min(result.pageSize, Math.max(0, result.total - (result.page - 1) * result.pageSize)),
  )
  return result
}

await isolatedWorkspace(async (restart) => {
  const data = exampleData('2026-12-28')
  const label = 'OR "quoted" = \\'
  const rows = Array.from({ length: 127 }, (_, i) => ({
    ...draftItem('issue'),
    id: 'zep' + i,
    title: 'Zeppelin ' + i,
    updated: 1700000000000 + i,
    projectId: 'migrate',
    owner: i % 2 ? 'leo' : 'maya',
    status: i % 3 ? 'Completed' : 'Planned',
    labels: [i % 4 ? 'other' : label],
    priority: i % 2 ? 'High' : 'Low',
    pinned: i % 4 === 1,
    body: 'Cloud harbor',
  }))
  data.items.push(...rows, { ...draftItem('document'), id: 'zeppelin', title: 'Zeppelin guide' })
  const res = await post('/imports', data, 0)
  assert.equal(res.ok, true, await res.text())
  // No search or prepare request is allowed to seed the index before these checks.
  await wait(1800)
  // A first MCP call also uses the already prepared public indexes.
  const warmMcp = async (q) => {
    const start = performance.now()
    const response = await post('/search/mcp', { query: q, scope: 'all', limit: 3 }, 1)
    const data = await response.json()
    ;(timings.mcpConcurrent ??= []).push(performance.now() - start)
    assert.equal(response.status, 200)
    assert.equal(data.revision, 1)
    return data
  }
  const [mcp] = await Promise.all(['zeppelin', 'checkout', 'ledger', 'migration'].map(warmMcp))
  assert.equal(mcp.total, 128)
  assert.ok(mcp.knowledge.total >= 128)
  const first = await page()
  assert.equal(first.total, 128)
  assert.equal(first.pageSize, 50)
  assert.equal(first.hits[0].id, 'zeppelin')
  assert.deepEqual(first.counts, { All: 128, Tasks: 127, Projects: 0, Documents: 1 })
  // Readers of one ready revision must never be mistaken for index writers.
  for (const pageSize of [11, 12, 13]) {
    const group = await Promise.all(
      ['Zeppelin', 'harbor', 'checkout', 'payment'].map((q) => page({ q, pageSize }, 'concurrent')),
    )
    assert.equal(group[0].total, 128)
    assert.equal(group[1].total, 127)
  }
  const recent = ['zep6', 'zep3']
  const boosted = await page({ recent }, 'personalized')
  assert.deepEqual(
    boosted.hits.slice(0, 3).map((h) => h.id),
    ['zeppelin', 'zep6', 'zep3'],
  )
  assert.deepEqual(Object.keys(boosted.hits[1]).sort(), ['_rankingScore', 'id'])
  assert.deepEqual(boosted.counts, first.counts)
  for (let repeat = 0; repeat < 20; repeat++) {
    const cached = await page({ recent }, 'cached')
    assert.deepEqual(cached, boosted)
  }
  for (const query of [
    { recent },
    { recent, scope: 'Tasks' },
    { recent, q: '"Cloud harbor"' },
    {},
    { scope: 'Tasks' },
    { filters: { kind: 'issue', flags: ['closed'] } },
    { q: '', scope: 'Tasks', filters: { project: 'migrate' } },
    { newest: true },
    { q: '"Cloud harbor"' },
  ]) {
    const ids = []
    let result
    for (let n = 1; n <= 12; n++) {
      result = await page({ ...query, page: n, pageSize: 17 })
      ids.push(...result.hits.map((h) => h.id))
      if (!result.hasMore) break
    }
    assert.equal(new Set(ids).size, result.total)
    if (query.recent) {
      const full = await page({ ...query, pageSize: 200 }, 'personalized')
      assert.deepEqual(
        ids,
        full.hits.map((h) => h.id),
      )
    }
    if (query.filters?.flags)
      assert.deepEqual(
        ids.sort(),
        rows
          .filter((r) => r.status === 'Completed')
          .map((r) => r.id)
          .sort(),
      )
    if (query.newest)
      assert.deepEqual(
        ids.filter((id) => id !== 'zeppelin'),
        rows.map((r) => r.id).reverse(),
      )
    if (query.scope) assert(ids.every((id) => id !== 'zeppelin'))
  }
  const filtered = await page(
    { scope: 'Tasks', filters: { project: 'migrate', person: 'maya', status: 'Planned', label } },
    'filters',
  )
  assert.equal(filtered.total, 11)
  const pinned = await page({ filters: { priority: 'High', flags: ['pinned', 'closed'] } }, 'filters')
  assert.deepEqual(
    pinned.hits.map((h) => h.id).sort(),
    rows
      .filter((r) => r.pinned && r.status === 'Completed')
      .map((r) => r.id)
      .sort(),
  )
  for (let i = 0; i < 20; i++) {
    const operators = await page(
      {
        q: '',
        page: 1,
        scope: 'Tasks',
        filters: {
          kind: 'issue',
          assignee: 'maya',
          flags: ['open'],
          after: 1700000000000,
          before: 1700000000012,
        },
      },
      'operators',
    )
    assert.deepEqual(operators.hits.map((h) => h.id).sort(), ['zep0', 'zep6'])
    assert.equal(operators.counts.All, 2)
  }
  assert.equal((await page({ filters: { label: 'OR scope = Other' } })).total, 0)
  assert.equal((await page({ scope: 'Documents' })).counts.Tasks, 127)
  for (const bad of [
    { page: 0 },
    { recent: Array(21).fill('test') },
    { recent: [''] },
    { recent: ['x'.repeat(257)] },
    { pageSize: 201 },
    { pageSize: 0 },
    { filters: { flags: ['unsupported'] } },
    { filters: { before: 1, after: 1 } },
    { filters: { nodeType: 'task' } },
    { filters: { hack: 'x' } },
    { scope: 'Invalid' },
  ]) {
    assert.equal((await post('/search', { q: 'zeppelin', ...bad })).status, 422)
  }
  const graph = Array.from({ length: 136 }, (_, i) => [
    'Astro ' + i,
    [],
    [],
    [i % 3 ? 'Task' : 'Project', i % 2 ? 'Delivery' : 'People', 'Branch'],
  ])
  const knowledge = { digest: createHash('sha256').update(JSON.stringify(graph)).digest('hex'), rows: graph }
  assert.equal((await post('/search', { q: '', knowledge, prepare: true }, 1)).status, 202)
  await wait(650)
  delete knowledge.rows
  const nodes = await page(
    { q: '', page: 1, knowledge, filters: { domain: 'Delivery', nodeType: 'project' } },
    'knowledge',
  )
  assert.equal(nodes.total, 23)
  assert(nodes.hits.every((h) => Number(h.id) % 6 === 3))
  for (let i = 0; i < 12; i++) {
    const result = await page(
      { q: 'Astro', knowledge, filters: { domain: 'Delivery' }, page: 2, pageSize: 50 },
      'knowledge',
    )
    assert.equal(result.total, 68)
    assert(result.hits.every((h) => Number(h.id) % 2))
  }
  // Insertion, movement, duplicates, and deletion change display positions.
  // The API must never expose internal content keys or stale page ordinals.
  const nextRows = [graph[91], graph[3], graph[3], ['Comet', [], [], ['Project', 'Delivery', 'Branch']]]
  const moved = { digest: createHash('sha256').update(JSON.stringify(nextRows)).digest('hex') }
  assert.equal(
    (await post('/search', { q: '', prepare: true, knowledge: { ...moved, rows: nextRows } }, 1)).status,
    202,
  )
  await wait(650)
  const browse = await page({ q: '', page: 1, knowledge: moved }, 'knowledge')
  assert.deepEqual(
    browse.hits.map((h) => h.id),
    ['0', '1', '2', '3'],
  )
  const duplicates = await page({ q: '"Astro 3"', knowledge: moved }, 'knowledge')
  assert.deepEqual(duplicates.hits.map((h) => h.id).sort(), ['1', '2'])
  assert.equal((await page({ q: 'Comet', knowledge: moved }, 'knowledge')).hits[0].id, '3')
  assert.equal((await page({ q: '"Astro 44"', knowledge: moved }, 'knowledge')).total, 0)
  assert.equal((await (await post('/search', { q: 'Astro', knowledge }, 1)).json()).status, 'projection')
  const update = await post('/tasks/zep1', { ...rows[1], title: 'Starflight' }, 1, 'PUT')
  assert.equal(update.status, 200)
  await wait(650)
  assert.equal((await page({ q: 'starflight' })).hits[0].id, 'zep1')
  assert.equal((await post('/search', { q: 'zeppelin', page: 2 }, 1)).status, 412)
  assert.equal((await post('/tasks/zep1', undefined, 2, 'DELETE')).status, 204)
  await wait(650)
  assert.equal((await page({ q: 'starflight' })).total, 0)
  await restart()
  await wait(2000)
  assert.equal((await page()).total, 127)
  for (const [kind, ms] of Object.entries(timings)) {
    ms.sort((a, b) => a - b)
    const p = (f) => ms[Math.ceil(ms.length * f) - 1].toFixed(1)
    console.log(kind, {
      n: ms.length,
      p50: p(0.5),
      p95: p(0.95),
      max: p(1),
      misses: ms.filter((m) => m >= 200).length,
    })
  }
})
