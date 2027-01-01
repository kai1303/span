import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { writeFile } from 'node:fs/promises'
import { resources } from '../src/domains/resources.ts'
import { draftItem } from '../src/workspace.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { query } from '../server/clickhouse.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

const pdf = await PDFDocument.create()
pdf.addPage().drawText('Synthetic applicant - platform engineer')
const cvPdf = { name: 'sample.pdf', base64: await pdf.saveAsBase64() }
const workspace = process.env.SPAN_ROLE === 'ic' ? 'ic' : 'personal'
const times = new Map()
const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
let etag
async function request(method, path, expected, body, tag = etag) {
  const headers = {}
  if (method !== 'GET' && tag) headers['If-Match'] = tag
  if (body) headers['Content-Type'] = 'application/json'
  const start = performance.now()
  const response = await fetch(base + workspace + path, {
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
      assert.equal(response.headers.get('location'), '/api/v1/workspaces/' + workspace + path + '/' + body.id)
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
  if (workspace === 'ic' && kind === 'issue')
    item.checkpoint = { at: 1770000000000, note: 'Check CI on the active change' }
  if (workspace === 'ic' && kind === 'document') item.standupThrough = 1770000000000
  if (kind === 'person') item.githubId = 'benchmark-account'
  if (kind === 'candidate') item.candidate = { ...item.candidate, cv: '', cvPdf }
  const target = path + '/' + item.id
  assert.equal((await request('POST', path, 201, item)).id, item.id)
  assert.equal((await request('GET', path + '?limit=1&q=Benchmark', 200)).items[0].id, item.id)
  assert.equal((await request('GET', target, 200)).title, item.title)
  const replaced = await request('PUT', target, 200, { ...item, title: 'Replacement' })
  assert.equal(replaced.title, 'Replacement')
  assert.equal((await request('PATCH', target, 200, { title: 'Updated' })).title, 'Updated')
  const activity = await request('GET', target + '/activity', 200)
  assert.deepEqual(
    activity.map((event) => event.created),
    [true, false, false],
  )
  assert.deepEqual(activity[2].fields, ['title'])
  assert.equal(activity[2].revision, Number(JSON.parse(etag)))
  await request('DELETE', target, 204)
  await request('GET', target + '/activity', 404)
  await request('GET', target, 404)
}

async function exerciseImpact(round) {
  const path = '/impact-entries'
  const base = { id: 'bench-impact', date: '2026-12-28', note: 'Synthetic outcome. '.repeat(50) }
  const row = {
    ...base,
    ...[
      { kind: 'entry', title: 'Reduced latency', category: 'Delivery', source: 'task:example', goalId: '' },
      { kind: 'goal', title: 'Performance analysis', stage: 'Practicing', feedback: 'Keep measuring' },
      { kind: 'assessment', title: 'Quarterly review', start: '2026-10-01' },
      { kind: 'focus', planned: 60, actual: 45, interruptions: 2 },
    ][round % 4],
  }
  const target = path + '/' + row.id
  assert.deepEqual(await request('POST', path, 201, row), row)
  assert.deepEqual(await request('GET', path, 200), [row])
  assert.deepEqual(await request('GET', target, 200), row)
  const edited = { ...row, note: 'Edited outcome' }
  assert.deepEqual(await request('PUT', target, 200, edited), edited)
  await request('DELETE', target, 204)
  await request('GET', target, 404)
}

async function seedHistory(database) {
  assert.match(database, /^workspace_test_[a-f0-9]{24}(_ic)?$/)
  const samples = Array.from({ length: 4 }, (_, i) => ({
    repo: 'demo/repo-' + i,
    open: workspace === 'ic' ? 50 : 0,
    ...(workspace === 'ic' && {
      engineering: Array.from({ length: 100 }, (_, j) => ({
        number: j + 1,
        mine: j % 2 === 0,
        reviewed: j % 2 ? [1769999999] : [],
        earlierReviews: false,
        decision: 'APPROVED',
        head: 'abcdef1'.padEnd(40, '0'),
        state: 'SUCCESS',
        checks: Array.from({ length: 10 }, (_, i) => ({ name: 'Test suite ' + i, state: 'SUCCESS' })),
        moreChecks: false,
      })),
      personal: {
        partial: false,
        pulls: Array.from({ length: 50 }, (_, j) => ({
          number: j + 251,
          title: 'Review open changes ' + j,
          author: j % 2 ? 'demo' : 'peer',
          mine: !!(j % 2),
          draft: false,
          updated: 1770000000,
          requestedAt: j % 2 ? null : 1769999999,
          requests: 1,
          decision: 'REVIEW_REQUIRED',
          merge: 'BLOCKED',
          checks: 'SUCCESS',
        })),
      },
    }),
    merged: 50,
    firstReview: [],
    mergeTime: [],
    waiting: [],
    flow: Array.from({ length: 250 }, (_, j) => ({
      number: j + 1,
      title: 'Shipping change ' + j,
      created: 1769900000 - j * 3600,
      merged: 1770000000 - j * 3600,
      requested: 1769920000 - j * 3600,
      first: 1769940000 - j * 3600,
      approved: 1769960000 - j * 3600,
      waiting: false,
      draft: false,
      partial: false,
      changes: j % 3,
      sha: 'abcdef1'.padEnd(40, '0'),
      pending: null,
    })),
    history: Array.from({ length: 250 }, (_, j) => ({
      title: 'Review scoped changes ' + j,
      number: j + 1,
      merged: 1770000000 - j * 3600,
      author: { login: 'author', id: 'one' },
      reviews: [{ at: 1769999000 - j * 3600, user: { login: 'reviewer', id: 'two' } }],
    })),
  }))
  const selection = {
    repos: samples.map((s) => s.repo),
    requests: false,
    firstReview: false,
    mergeTime: false,
    insights: true,
    flow: true,
    delivery: false,
    people: true,
    personal: workspace === 'ic',
    engineering: workspace === 'ic',
  }
  const payload = JSON.stringify([
    1,
    {
      viewer: { login: 'demo', id: 'demo' },
      synced: 1770000000,
      next: 0,
      paused: true,
      error: null,
      selection,
      samples,
    },
  ])
  await query(
    'INSERT INTO ' + database + '.sync_log FORMAT JSONEachRow',
    JSON.stringify({ stream: 'github/pull-requests', key: '', version: 1, payload }) + '\n',
  )
}
await isolatedWorkspace(async (restart, database) => {
  assert.equal((await request('GET', '', 200)).revision, 0)
  await request('POST', '/imports', 428, seed, null)
  await request('POST', '/imports', 200, seed)
  await request('POST', '/imports', 412, seed, '"0"')
  await seedHistory(database + (workspace === 'ic' ? '_ic' : ''))
  await restart()
  const sample = await fetch(base + (workspace === 'ic' ? 'ic-example' : 'example'))
  assert.equal((await sample.json()).data.items.length, 0)
  for (let round = 0; round < 10; round++) {
    assert.equal((await request('GET', '', 200)).data.items.length, seed.items.length + round)
    assert.ok(Object.keys(await request('GET', '/task-transitions', 200)).length > 0)
    const github = '/integrations/github'
    assert.equal((await request('GET', github, 200)).selection.people, true)
    const sample = (await request('GET', github + '/pull-requests', 200)).samples[0]
    if (workspace === 'ic') {
      assert.equal(sample.personal.pulls.length, 50)
      assert.equal(sample.engineering[0].checks.length, 10)
    }
    assert.equal(sample.history.length, 250)
    assert.equal(sample.flow.length, 250)
    const extra = {
      ...draftItem('issue'),
      title: 'Additional task',
      target: seed.items.find((r) => r.id === 'stand').start,
      updated: Date.now(),
    }
    await request('POST', '/imports', 200, { items: [extra], descriptions: {} })
    const state = [undefined, 'unread', { snoozedUntil: extra.updated + 3600000 }, 'dismissed'][round % 4]
    const receipt = { updated: extra.updated, reason: 'today', ...(state && { state }) }
    const reads = await request('PATCH', '/notification-reads', 200, { [extra.id]: receipt })
    assert.deepEqual(reads[extra.id], receipt)
    if (workspace === 'ic') await exerciseImpact(round)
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
