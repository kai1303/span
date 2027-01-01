import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { query } from '../server/clickhouse.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async (restart, database) => {
  const base = 'http://127.0.0.1:5188/api/v1/workspaces/'
  const times = new Map()
  const headers = { 'Content-Type': 'application/json', 'If-Match': '"0"' }
  async function request(
    path = '',
    method = 'GET',
    payload,
    status = method === 'GET' ? 200 : 204,
    space = 'ic',
    options = headers,
  ) {
    const start = performance.now()
    const response = await fetch(base + space + '/agent-chats' + path, {
      method,
      headers: options,
      body: JSON.stringify(payload),
    })
    const body = await response.text()
    const duration = performance.now() - start
    assert.equal(response.status, status, body.slice(0, 250))
    if (status < 300) {
      assert.equal(response.headers.get('etag'), '"0"')
      const operation = path.endsWith('/title')
        ? 'title'
        : path.endsWith('/read')
          ? 'read'
          : path.includes('turns')
            ? 'turn'
            : path
              ? 'chat'
              : 'index'
      const key = method + ' ' + operation
      if (!times.has(key)) times.set(key, [])
      times.get(key).push(duration)
    }
    if (body) return JSON.parse(body)
  }
  const message = {
    text: 'Show the migration pipeline',
    quote: 'Compare the primary and replica.',
    sources: [{ id: 'Document', title: 'Migration plan', href: '#/documents/one' }],
    pending: true,
    spanMcp: true,
    tools: false,
    context: { id: 'Test', title: 'Test story', href: '#/blogs?article=one' },
  }
  const response = { ...message, pending: false, reply: 'Example answer. '.repeat(250) }
  const chat = '/' + randomUUID()
  const turn = chat + '/turns/' + randomUUID()
  const titlePath = chat + '/title'
  const rename = { title: '  Rollout plan  ', titleRevision: 0 }
  await request(titlePath, 'PUT', rename, 404)
  await request(titlePath, 'PUT', rename, 428, 'ic', { 'Content-Type': 'application/json' })
  await request(titlePath, 'PUT', rename, 412, 'ic', { ...headers, 'If-Match': '"1"' })
  await request(titlePath, 'PUT', { title: 'No revision' }, 422)
  await request(titlePath, 'PUT', { ...rename, text: 'Do not rewrite' }, 422)
  for (const title of ['', '  ', 'a\nb', 'a\rb', 'a\u2028b', '🌿'.repeat(161)])
    await request(titlePath, 'PUT', { ...rename, title }, 422)
  await request(turn, 'PUT', message, 428, 'ic', { 'Content-Type': 'application/json' })
  await request(turn, 'PUT', message, 412, 'ic', { ...headers, 'If-Match': '"1"' })
  await request(turn, 'PUT', { ...message, files: ['secret'] }, 422)
  await request(turn, 'PUT', { ...message, unread: true }, 422)
  await request(turn, 'PUT', { ...message, images: ['private'] }, 422)
  await request(turn, 'PUT', { ...message, quote: 'x'.repeat(4001) }, 422)
  await request(
    turn,
    'PUT',
    { ...message, context: { ...message.context, href: 'javascript:alert(1)' } },
    422,
  )
  await request('/bad-id', 'GET', undefined, 404)
  await request(turn, 'PUT', { ...message, sources: [{ ...message.sources[0], text: 'private' }] }, 422)
  await request(turn, 'PUT', { ...message, sources: Array(5).fill(message.sources[0]) }, 422)
  await request(turn, 'PUT', message)
  const other = chat + '/turns/' + randomUUID()
  await request(other, 'PUT', { ...response, text: 'Another question' })
  await request(turn, 'PUT', response)
  await request(turn, 'PUT', message)
  await request(turn, 'PUT', { ...response, text: 'Different' }, 409)
  await restart()
  assert.deepEqual(await request(), [{ id: chat.slice(1), title: message.text, titleRevision: 0 }])
  const rows = await request(chat)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].reply, response.reply)
  assert.equal(rows[0].quote, message.quote)
  assert.deepEqual(rows[0].sources, message.sources)
  assert.equal(rows[0].pending, false)
  assert.equal(rows[1].text, 'Another question')
  const receipt = chat + '/read'
  const first = randomUUID()
  const second = randomUUID()
  const unseen = { ...response, unread: true }
  await request(chat + '/turns/' + first, 'PUT', unseen)
  await request(titlePath, 'PUT', rename, 404, 'personal')
  await request(titlePath, 'PUT', rename)
  await request(titlePath, 'PUT', rename, 409)
  await restart()
  assert.deepEqual((await request())[0], {
    id: chat.slice(1),
    title: 'Rollout plan',
    titleRevision: 1,
    unread: 'ready',
  })
  const [renamed] = await request(chat)
  assert.deepEqual(renamed, { ...rows[0], chatTitle: 'Rollout plan', titleRevision: 1 })
  assert.equal((await request(chat)).at(-1).unreadTurn, first)
  await request(receipt, 'PUT', { turn: first }, 412, 'ic', { ...headers, 'If-Match': '"1"' })
  await request(receipt, 'PUT', { turn: 'bad' }, 422)
  await request(receipt, 'PUT', { turn: first }, 404, 'personal')
  await request(chat + '/turns/' + second, 'PUT', { ...unseen, error: 'Timeout' })
  const contenders = ['New heading', '🌿'.repeat(160)]
  const race = await Promise.all(
    contenders.map((title) =>
      fetch(base + 'ic/agent-chats' + titlePath, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ title, titleRevision: 1 }),
      }),
    ),
  )
  assert.deepEqual(race.map((r) => r.status).sort(), [204, 409])
  const winner = contenders[race.findIndex((r) => r.status === 204)]
  assert.equal((await request())[0].title, winner)
  await request(receipt, 'PUT', { turn: first })
  assert.equal((await request())[0].unread, 'failed')
  assert.equal((await request(chat)).at(-1).unreadTurn, second)
  await request(receipt, 'PUT', { turn: second })
  await request(receipt, 'PUT', { turn: second })
  await request(chat + '/turns/' + second, 'PUT', { ...unseen, error: 'Timeout' })
  await restart()
  assert.equal((await request())[0].unread, undefined)
  assert.equal((await request())[0].title, winner)
  assert.equal((await request(chat))[0].titleRevision, 2)
  assert.ok((await request(chat)).every((row) => !row.unreadTurn && !row.unread))
  for (const space of ['example', 'ic-example', 'personal']) {
    assert.deepEqual(await request('', 'GET', undefined, 200, space), [])
    await request(chat, 'GET', undefined, 404, space)
    await request(turn, 'PUT', { ...response, text: space }, 204, space)
    await request(titlePath, 'PUT', { ...rename, title: space + ' title' }, 204, space)
  }
  assert.equal((await request())[0].title, winner)
  await request(chat, 'DELETE')
  await request(titlePath, 'PUT', { ...rename, titleRevision: 2 }, 404)
  await request(receipt, 'PUT', { turn: second }, 404)
  await request(turn, 'PUT', response, 404)
  await request(chat, 'GET', undefined, 404)
  assert.deepEqual(await request(), [])
  for (const space of ['example', 'ic-example', 'personal']) {
    assert.equal((await request(chat, 'GET', undefined, 200, space))[0].text, space)
    assert.equal((await request('', 'GET', undefined, 200, space))[0].title, space + ' title')
  }
  const boundary = '/' + randomUUID()
  const title = 'Review migration plan and list remaining deployment risks for production'
  const prompt = title + '  \nDetails'
  await request(boundary + '/turns/' + randomUUID(), 'PUT', { ...response, text: prompt })
  await restart()
  assert.equal((await request())[0].title, title)
  const [restored] = await request(boundary)
  assert.equal(restored.chatTitle, title)
  assert.equal(restored.text, prompt)
  await request(boundary, 'DELETE')

  const long = '/' + randomUUID()
  const key = long + '/turns/' + randomUUID()
  const text = 'Capacity   planning\n' + 'Detailed question. '.repeat(500)
  await request(key, 'PUT', { ...message, text })
  assert.equal((await request())[0].title, 'Capacity planning')
  const explicit = '🌿'.repeat(160)
  await request(long + '/title', 'PUT', { title: explicit, titleRevision: 0 })
  await request(key, 'PUT', { ...response, text })
  assert.equal((await request())[0].title, explicit)
  assert.equal((await request(long))[0].text, text)
  await request(long, 'DELETE')

  // Old writers truncated the head, but kept the entire attachment name in the turn.
  for (const unread of [false, true]) {
    const id = randomUUID()
    const path = '/' + id
    const turn = randomUUID()
    const text = ' '.repeat(160) + 'plan.txt'
    const title = text.slice(0, 160)
    const head = unread ? { title, turn, failed: false } : title
    const row = (key, value) =>
      JSON.stringify({
        stream: 'agent/chats/personal/' + id,
        key,
        version: 1,
        payload: JSON.stringify([1, value]),
      })
    await query(
      'INSERT INTO ' + database + '_ic.sync_log FORMAT JSONEachRow',
      row('', head) + '\n' + row(turn, { ...response, text }),
    )
    const [summary] = await request()
    assert.equal(summary.id, id)
    assert.equal(summary.title, 'Untitled chat')
    assert.equal(summary.unread, unread ? 'ready' : undefined)
    const [opened] = await request(path)
    assert.equal(opened.chatTitle, summary.title)
    assert.equal(opened.text, text)
    assert.equal(opened.unreadTurn, unread ? turn : undefined)
    await request(path + '/title', 'PUT', rename)
    await request(path + '/read', 'PUT', { turn: randomUUID() })
    assert.deepEqual(await request(path), [{ ...opened, chatTitle: 'Rollout plan', titleRevision: 1 }])
    await request(path + '/read', 'PUT', { turn })
    assert.equal((await request(path))[0].unreadTurn, undefined)
    assert.deepEqual(await request(), [{ id, title: 'Rollout plan', titleRevision: 1 }])
    await request(path, 'DELETE')
    assert.deepEqual(await request(), [])
    await request(path, 'GET', undefined, 404)
    await request(path + '/title', 'PUT', { ...rename, titleRevision: 1 }, 404)
  }

  times.clear()
  for (let n = 0; n < 20; n++) {
    const id = '/' + randomUUID()
    const turn = randomUUID()
    const key = id + '/turns/' + turn
    await request(key, 'PUT', message)
    await request(key, 'PUT', unseen)
    await request(id + '/title', 'PUT', rename)
    await request()
    await request(id)
    await request(id + '/read', 'PUT', { turn })
    await request(id, 'DELETE')
  }
  for (const [op, samples] of times) {
    samples.sort((a, b) => a - b)
    const marks = [0.5, 0.95, 1].map((p) => samples[Math.ceil(samples.length * p) - 1].toFixed(1))
    console.log(
      op,
      samples.length,
      'p50/p95/max ms',
      marks.join('/'),
      'misses',
      samples.filter((t) => t >= 200).length,
    )
  }
})
