import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
const path = '/integrations/google-calendar'
const latency = new Map()
await isolatedWorkspace(async (restart) => {
  async function request(method, suffix, status, headers = {}, space = 'personal', input = {}) {
    const start = performance.now()
    const response = await fetch(base + space + path + suffix, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: ['GET', 'DELETE'].includes(method) ? undefined : JSON.stringify(input),
    })
    const value = await response.json()
    const duration = performance.now() - start
    assert.equal(response.status, status)
    if (status >= 400) assert.match(response.headers.get('content-type'), /problem/)
    const key = method + ' ' + (suffix || '/') + ' ' + status
    const times = latency.get(key) ?? []
    times.push(duration)
    latency.set(key, times)
    return { value, tag: response.headers.get('etag') }
  }
  const { tag, value } = await request('GET', '', 200)
  assert.equal(value.configured, false)
  assert.equal(value.connected, false)
  assert.equal(value.version, 0)
  await request('GET', '', 404, {}, 'example')
  await request('GET', '/events?token=oops', 400)
  await request('POST', '/authorizations', 428)
  const headers = { 'If-Match': tag, 'X-Connection-Version': '0' }
  await request('PUT', '', 422, headers)
  await request('POST', '/runs', 412, { ...headers, 'If-Match': '"1"' })
  await request('DELETE', '', 412, { ...headers, 'X-Connection-Version': '1' })
  for (let i = 0; i < 20; i++) {
    await request('GET', '', 200)
    assert.deepEqual((await request('GET', '/events', 200)).value, [])
    await request('POST', '/authorizations', 403, headers)
    await request('PUT', '', 403, headers, 'personal', { selected: [], paused: true })
    await request('POST', '/runs', 403, headers)
    await request('DELETE', '', 403, headers)
  }
  await restart()
  assert.equal((await request('GET', '', 200)).value.connected, false)
})
let misses = 0
for (const [key, times] of latency) {
  times.sort((a, b) => a - b)
  misses += times.filter((t) => t >= 200).length
  const p = (q) => times[Math.ceil(q * times.length) - 1].toFixed(2)
  console.log(key, times.length, 'p50/p95/max (ms)', p(0.5), p(0.95), p(1))
}
assert.equal(misses, 0)
