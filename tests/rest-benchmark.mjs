import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { resources } from '../src/domains/resources.ts'
import { draftItem } from '../src/workspace.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

const times = new Map()
const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
let etag
async function request(method, path, expected, body, tag = etag) {
  const headers = {}
  if (method !== 'GET' && tag) headers['If-Match'] = tag
  if (body) headers['Content-Type'] = 'application/json'
  const start = performance.now()
  const response = await fetch(base + 'personal' + path, {
    method,
    body: JSON.stringify(body),
    headers,
    signal: AbortSignal.timeout(5000),
  }).catch((cause) => {
    throw Error(method + ' ' + path + ' at ' + etag, { cause })
  })
  const raw = await response.text()
  const ms = performance.now() - start
  if (ms >= 200) console.error(method, path, etag, ms.toFixed(2) + ' ms')
  assert.equal(response.status, expected, method + ' ' + path + ' ' + raw.slice(0, 200))
  if (response.ok) {
    const key = method + ',/api/v1/workspaces/{space}' + path.split('?')[0].replace(/\/bench-[^/]+/, '/{id}')
    if (!times.has(key)) times.set(key, [])
    times.get(key).push(ms)
    etag = response.headers.get('etag')
    assert.match(etag, /^"\d+"$/)
    if (expected === 201)
      assert.equal(response.headers.get('location'), '/api/v1/workspaces/personal' + path + '/' + body.id)
  } else assert.match(response.headers.get('content-type'), /^application\/problem\+json/)
  return raw && JSON.parse(raw)
}

const seed = exampleData()
for (let i = seed.items.length; i < 1000; i++) {
  seed.items.push({
    ...draftItem('issue'),
    title: 'Follow up ' + i,
    body: 'Review the previous delivery milestone.',
    updated: Date.now() - i,
  })
}
async function exercise(kind, path) {
  const source = seed.items.find((r) => r.kind === kind) ?? {
    ...draftItem(kind),
    body: 'https://example.org/',
  }
  const item = { ...source, id: 'bench-' + kind, title: 'Benchmark ' + kind }
  const target = path + '/' + item.id
  assert.equal((await request('POST', path, 201, item)).id, item.id)
  assert.equal((await request('GET', path + '?limit=1&q=Benchmark', 200)).items[0].id, item.id)
  assert.equal((await request('GET', target, 200)).title, item.title)
  const replaced = await request('PUT', target, 200, { ...item, title: 'Replacement' })
  assert.equal(replaced.title, 'Replacement')
  assert.equal((await request('PATCH', target, 200, { title: 'Updated' })).title, 'Updated')
  const activity = await request('GET', target + '/activity', 200)
  assert.deepEqual(activity.map((event) => event.created), [true, false, false])
  assert.deepEqual(activity[2].fields, ['title'])
  assert.equal(activity[2].revision, Number(JSON.parse(etag)))
  await request('DELETE', target, 204)
  await request('GET', target + '/activity', 404)
  await request('GET', target, 404)
}

await isolatedWorkspace(async (restart) => {
  assert.equal((await request('GET', '', 200)).revision, 0)
  await request('POST', '/imports', 428, seed, null)
  await request('POST', '/imports', 200, seed)
  await request('POST', '/imports', 412, seed, '"0"')
  await restart()
  const sample = await fetch(base + 'example')
  assert.equal((await sample.json()).data.items.length, 0)
  for (let round = 0; round < 10; round++) {
    assert.equal((await request('GET', '', 200)).data.items.length, seed.items.length + round)
    const extra = { ...draftItem('issue'), title: 'Additional task' }
    await request('POST', '/imports', 200, { items: [extra], descriptions: {} })
    for (const [kind, path] of Object.entries(resources)) await exercise(kind, '/' + path)
  }
})
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const pct = (q) => sorted[Math.ceil(values.length * q) - 1].toFixed(2)
  return [values.length, pct(0.5), pct(0.95), pct(1), values.filter((ms) => ms >= 200).length]
}
const all = [...times.values()].flat()
const rows = [
  'method,path,requests,median_ms,p95_ms,max_ms,at_or_over_200_ms',
  ...[...times].map(([key, v]) => [key, ...stats(v)].join(',')),
]
if (process.env.REPORT) await writeFile(process.env.REPORT, rows.join('\n') + '\n')
console.log(times.size + ' REST operations. Requests, median ms, p95 ms, max ms, misses:', stats(all))
assert.ok(
  all.every((ms) => ms < 200),
  'A request exceeded the latency target',
)
