import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { draftItem } from '../src/workspace.ts'

const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
const post = (path, body, revision, method = 'POST') =>
  fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(revision == null ? {} : { 'If-Match': '"' + revision + '"' }),
    },
    body: body && JSON.stringify(body),
  })
const timings = { keyword: [], related: [], preparing: [], knowledge: [] }
function projection(rows) {
  return {
    digest: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    rows,
  }
}
async function search(name, q, related = false, graph) {
  let sendRows = false
  const begin = performance.now()
  for (let tries = 0; tries < 200; tries++) {
    const start = performance.now()
    const knowledge = graph && (sendRows ? graph : { digest: graph.digest })
    const res = await post(name + '/search', { q, related, knowledge })
    const result = await res.json()
    timings[res.status === 202 ? 'preparing' : graph ? 'knowledge' : related ? 'related' : 'keyword'].push(
      performance.now() - start,
    )
    assert.equal(res.headers.get('etag'), '"' + result.revision + '"')
    if (res.status === 202) {
      sendRows = result.status === 'projection'
      if (!sendRows) await wait(100)
      continue
    }
    assert.equal(res.status, 200, JSON.stringify(result))
    assert.equal(result.engine, 'meilisearch')
    assert.equal(result.related, related)
    if (tries)
      console.log(
        name,
        related ? 'hybrid' : 'keyword',
        'first results including index work and retries',
        Math.round(performance.now() - begin),
        'ms',
      )
    return result.hits.map((h) => h.id)
  }
  throw Error('Index did not become ready')
}
await isolatedWorkspace(async (restart) => {
  const example = exampleData('2026-12-28')
  const res = await post('example/imports', example, 0)
  assert(res.ok, await res.text())
  assert.equal((await fetch(base + 'example/search')).status, 405)
  assert.equal((await post('example/search', { q: ' ' })).status, 422)
  assert.equal((await post('example/search', { q: 'abc', index: 'personal' })).status, 422)
  assert.equal((await post('example/search?q=abc', { q: 'abc' })).status, 422)
  assert.equal((await post('other/search', { q: 'abc' })).status, 404)
  assert((await search('example', 'taskreview')).includes('review'))
  assert((await search('example', 'paymnt')).includes('migrate'))
  assert((await search('example', '"payment migration"')).includes('review'))
  const privateRows = example.items.filter((r) => ['position', 'candidate'].includes(r.kind))
  assert(privateRows.length)
  for (const row of privateRows.slice(0, 3)) assert(!(await search('example', row.title)).includes(row.id))
  for (const space of ['ic', 'ic-example', 'personal']) assert.deepEqual(await search(space, 'payment'), [])
  const task = {
    ...draftItem('issue'),
    id: 'review',
    title: 'Bank card checkout declined',
    body: 'Payment processing failed',
  }
  assert.equal((await post('personal/tasks', task, 0)).status, 201)
  assert.deepEqual(await search('personal', 'declined'), ['review'])
  assert.deepEqual(await search('example', 'declined'), [])
  if (process.env.SPAN_TEST_EMBEDDINGS) {
    assert.deepEqual(await search('personal', 'credit transaction failure'), [])
    assert.deepEqual(await search('personal', 'credit transaction failure', true), ['review'])
    await search('example', 'payment migration', true)
    for (const scope of ['All', 'Tasks']) {
      const pages = []
      for (let page = 1; page < 50; page++) {
        const result = await (
          await post('example/search', { q: 'payment migration', related: true, scope, page, pageSize: 6 })
        ).json()
        pages.push(...result.hits.map((h) => h.id))
        if (!result.hasMore) break
      }
      const full = await (
        await post('example/search', { q: 'payment migration', related: true, scope, page: 1, pageSize: 200 })
      ).json()
      assert.deepEqual(
        pages,
        full.hits.map((h) => h.id),
      )
      assert.equal(new Set(pages).size, full.total)
      assert.equal(full.total, full.counts[scope])
    }
    for (let i = 0; i < 30; i++)
      await search(
        'example',
        ['credit transaction failure', 'service outage', 'release', 'planning meeting'][i % 4],
        true,
      )
  }
  assert.equal(
    (await post('personal/tasks/review', { ...task, title: 'Quarterly report', body: '' }, 1, 'PUT')).status,
    200,
  )
  assert.deepEqual(await search('personal', 'declined'), [])
  assert.deepEqual(await search('personal', 'quarterly'), ['review'])
  assert.equal((await post('personal/tasks/review', undefined, 2, 'DELETE')).status, 204)
  assert.deepEqual(await search('personal', 'quarterly'), [])
  const graph = projection([
    ['Marin', ['Northstar'], ['Owns Mercury', 'Reviewed evidence for billing'], ['People']],
  ])
  assert.equal(
    (
      await post('example/search', {
        q: 'billing',
        knowledge: { ...graph, rows: [] },
      })
    ).status,
    422,
  )
  // IC Knowledge has its own projection and must never populate EM search.
  assert.deepEqual(await search('ic', 'billing', false, graph), ['0'])
  assert.equal(
    (await post('example/search', { q: 'billing', knowledge: { digest: graph.digest } })).status,
    202,
  )
  for (let i = 0; i < 24; i++)
    assert.deepEqual(await search('example', ['Northstr', 'owns mercury', 'billing'][i % 3], false, graph), [
      '0',
    ])
  assert.deepEqual(await search('example', 'Northstar'), [])
  assert.deepEqual(await search('personal', 'Northstar', false, projection([])), [])
  assert.deepEqual(await search('personal', 'Northstar', false, graph), ['0'])
  assert.deepEqual(await search('example', 'Northstar', false, projection([['Coral', [], [], []]])), [])
  if (process.env.SPAN_TEST_EMBEDDINGS) {
    assert.deepEqual(await search('example', 'owns mercury', true, graph), ['0'])
    const guide = {
      ...draftItem('document'),
      id: 'guide',
      title: 'Guide',
      body:
        'Garden maintenance and watering schedules. '.repeat(61) +
        'Bank card checkout declined. Payment processing failed. '.repeat(8),
    }
    assert.equal((await post('personal/documents', guide, 3)).status, 201)
    assert.deepEqual(await search('personal', 'credit transaction failure'), [])
    assert.deepEqual(await search('personal', 'credit transaction failure', true), ['guide'])
    const semantic = await (
      await post('personal/search', { q: 'credit transaction failure', related: true })
    ).json()
    const [hit] = semantic.hits
    assert.deepEqual(Object.keys(hit).sort(), ['_rankingScore', 'id', 'passage'])
    assert.match(guide.body.slice(...hit.passage), /Bank card checkout declined/)
    assert(!JSON.stringify(semantic).includes('Payment processing failed'))
    assert.deepEqual(await search('personal', '"payment processing failed"'), ['guide'])
    assert.equal(
      (await post('personal/documents/guide', { ...guide, body: 'Garden maintenance' }, 4, 'PUT')).status,
      200,
    )
    assert.deepEqual(await search('personal', 'credit transaction failure', true), [])
  }
  await restart()
  assert((await search('example', 'taskreview')).includes('review'))
  for (let i = 0; i < 60; i++)
    await search(
      'example',
      ['payment', 'review', '"Payment migration"', 'taskreview', 'zzzznotfound', 'rollbck'][i % 6],
    )
  for (const [kind, ms] of Object.entries(timings)) {
    if (!ms.length) continue
    ms.sort((a, b) => a - b)
    const p = (f) => ms[Math.ceil(ms.length * f) - 1].toFixed(1)
    console.log(kind, {
      n: ms.length,
      p50: p(0.5),
      p95: p(0.95),
      max: p(1),
      misses: ms.filter((v) => v >= 200).length,
    })
  }
  console.log('Meilisearch REST checks passed')
})
