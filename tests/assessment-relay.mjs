import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'

const root = 'http://127.0.0.1:5188/api/v1/workspaces/personal'
const requests = root + '/assessment-requests/engineer'
const samples = new Map()
async function call(name, url, method = 'GET', body, tag, token) {
  const start = performance.now()
  const res = await fetch(url, {
    method,
    headers: {
      ...(tag && { 'If-Match': tag }),
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  if (res.ok && name) {
    if (!samples.has(name)) samples.set(name, [])
    samples.get(name).push(performance.now() - start)
  }
  return {
    status: res.status,
    data: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null,
  }
}
await isolatedWorkspace(async (restart) => {
  const person = await call(
    null,
    root + '/people',
    'POST',
    { id: 'engineer', title: 'Test Engineer', body: 'Private' },
    '"0"',
  )
  assert.equal(person.status, 201)
  const quarter = '2026-Q4'
  const create = () => call('Create', requests, 'POST', { quarter }, '"1"')
  assert.equal((await call(null, requests, 'POST', { quarter }, '"0"')).status, 412)
  const invitation = await create()
  assert.equal(invitation.status, 201)
  const { id, link } = invitation.data
  assert.equal((await create()).status, 409)
  const url = new URL(link)
  const token = url.hash.slice(1)
  const form = url.origin + '/v1/form'
  const read = () => call('Open', form, 'GET', undefined, undefined, token)
  assert.equal((await call(null, url.origin + '/api/v1/workspaces/personal')).status, 404)
  assert.equal((await call(null, form)).status, 401)
  assert.equal(
    (await call(null, url.origin + '/v1/requests/' + '1'.repeat(64), 'GET', null, null, token)).status,
    401,
  )
  assert.deepEqual(Object.keys((await read()).data).sort(), ['expires', 'quarter'])
  await restart()
  assert.equal((await read()).status, 200)
  const answers = { impact: { self: 4, note: 'Improved checkout' } }
  const submit = (body) => call('Submit', form, 'POST', body, null, token)
  assert.equal((await submit({ impact: { ...answers.impact, manager: 4 } })).status, 422)
  assert.deepEqual(
    (await Promise.all([submit(answers), submit(answers)])).map((r) => r.status).sort(),
    [200, 410],
  )
  assert.equal((await read()).status, 410)
  assert.equal((await call(null, requests + '/' + id)).status, 409)
  assert.equal((await call(null, requests + '/' + id, 'DELETE', null, '"1"')).status, 409)
  const list = await call('List', requests)
  assert.equal(list.data.requests[0].submitted, true)
  assert(!JSON.stringify(list.data).includes('Improved'))
  const review = { quarter, target: 3, ratings: { design: { manager: 3, note: 'Private observation' } } }
  const patch = (revision) =>
    call('Save review', root + '/people/engineer', 'PATCH', { skillReviews: [review] }, revision)
  assert.equal((await patch('"1"')).status, 200)
  assert.deepEqual((await call('Compare', requests + '/' + id)).data.answers, answers)
  review.submission = id
  review.ratings.impact = { self: 4, selfNote: 'Improved checkout', note: '' }
  assert.equal((await patch('"2"')).status, 200)
  assert.equal((await call('Acknowledge', requests + '/' + id, 'DELETE', null, '"3"')).status, 204)
  assert.deepEqual((await call('List', requests)).data.requests, [])
  let revision = 3
  for (let i = 0; i < 12; i++) {
    const quarter = 2024 - Math.floor(i / 4) + '-Q' + ((i % 4) + 1)
    const item = await call('Create', requests, 'POST', { quarter }, JSON.stringify(String(revision)))
    const secret = new URL(item.data.link).hash.slice(1)
    const target = requests + '/' + item.data.id
    assert.equal((await call('Submit', form, 'POST', answers, null, secret)).status, 200)
    const manager = { quarter, target: 3, ratings: { impact: { manager: 3, note: 'Manager example' } } }
    const save = () =>
      call(
        'Save review',
        root + '/people/engineer',
        'PATCH',
        { skillReviews: [manager, review] },
        JSON.stringify(String(revision++)),
      )
    assert.equal((await save()).status, 200)
    assert.deepEqual((await call('Compare', target)).data.answers, answers)
    manager.submission = item.data.id
    Object.assign(manager.ratings.impact, { self: 4, selfNote: answers.impact.note })
    assert.equal((await save()).status, 200)
    assert.equal(
      (await call('Acknowledge', target, 'DELETE', null, JSON.stringify(String(revision)))).status,
      204,
    )
  }
  for (let i = 0; i < 12; i++) {
    const q = '2025-Q1'
    const item = await call('Create', requests, 'POST', { quarter: q }, JSON.stringify(String(revision)))
    assert.equal(item.status, 201)
    const secret = new URL(item.data.link).hash.slice(1)
    assert.equal((await call('Open', form, 'GET', null, null, secret)).status, 200)
    assert.equal((await call('List', requests)).status, 200)
    assert.equal(
      (await call('Revoke', requests + '/' + item.data.id, 'DELETE', null, JSON.stringify(String(revision))))
        .status,
      204,
    )
    assert.equal((await call(null, form, 'GET', null, null, secret)).status, 410)
  }
})
for (const [name, values] of samples) {
  values.sort((a, b) => a - b)
  const p = (v) => values[Math.ceil(v * values.length) - 1].toFixed(1)
  console.log(
    name,
    values.length,
    'p50',
    p(0.5),
    'p95',
    p(0.95),
    'max',
    p(1),
    'misses',
    values.filter((v) => v >= 200).length,
  )
}
