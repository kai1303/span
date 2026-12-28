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
const timings = { keyword: [], related: [], preparing: [] }
async function search(name, q, related = false) {
  const begin = performance.now()
  for (let tries = 0; tries < 200; tries++) {
    const start = performance.now()
    const res = await post(name + '/search', { q, related })
    const result = await res.json()
    timings[res.status === 202 ? 'preparing' : related ? 'related' : 'keyword'].push(
      performance.now() - start,
    )
    assert.equal(res.headers.get('etag'), '"' + result.revision + '"')
    if (res.status === 202) {
      await wait(100)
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
