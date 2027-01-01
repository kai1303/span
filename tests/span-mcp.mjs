// Real stdio handshake, tools and REST persistence. Only the isolated test API is used.
import { exampleData } from '../src/domains/workspace/sample.ts'
import { draftItem, kinds } from '../src/workspace.ts'
import { reportable } from '../src/domains/insights/privacy.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'

async function connect(database, space, writes, check) {
  const child = spawn(
    './backend/target/release/workspace-api',
    ['--mcp', space, ...(writes ? ['--allow-task-writes'] : [])],
    {
      env: { ...process.env, WORKSPACE_TEST_DB: database },
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  )
  const timeout = setTimeout(() => child.kill(), 30000)
  const stream = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  const send = (data) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n')
  async function request(method, params) {
    send({ method, params, id: ++id })
    const line = await stream.next()
    assert.ok(!line.done, 'MCP disconnected')
    const message = JSON.parse(line.value)
    assert.equal(message.id, id)
    return message
  }
  const call = async (name, args = {}, fails = false) => {
    const { result, error } = await request('tools/call', { name, arguments: args })
    assert.equal(!!(error || result.isError), fails, name + ' returned an unexpected status')
    return result?.structuredContent
  }
  try {
    const init = await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'span-test', version: '1' },
    })
    assert.ok(init.result.capabilities.tools)
    send({ method: 'notifications/initialized' })
    const catalog = (await request('tools/list', {})).result.tools
    assert.deepEqual(
      catalog.map((t) => t.name).sort(),
      [
        'span_get_record',
        'span_search',
        ...(writes ? ['span_create_task', 'span_set_task_status'] : []),
      ].sort(),
    )
    const schema = catalog.find((t) => t.name === 'span_search').inputSchema.properties
    for (const key of ['scope', 'related', 'newest', 'recent', 'query', 'kind', 'limit', 'offset'])
      assert.ok(schema[key], key)
    await check(call)
  } finally {
    clearTimeout(timeout)
    child.stdin.end()
    child.kill()
  }
}
await isolatedWorkspace(async (restart, database) => {
  const base = 'http://127.0.0.1:5188/api/v1/workspaces/example'
  const endpoint = base.replace('example', 'personal') + '/search/mcp'
  const request = (body, etag) =>
    fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(etag ? { 'if-match': etag } : {}) },
      body: JSON.stringify(body),
    })
  const post = async (path, revision, body) => {
    const res = await fetch(base + '/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'if-match': '"' + revision + '"' },
      body: JSON.stringify(body),
    })
    assert.equal(res.status, 201)
  }
  await post('projects', 0, {
    id: 'p',
    title: 'Migration',
    body: 'Project brief',
    summary: 'Quarterly cutover',
  })
  await post('people', 1, { id: 'private', title: 'Confidential' })
  await post('tasks', 2, { id: 'hidden', title: 'Private follow-up', sourceId: 'private' })
  await connect(database, 'example', false, async (call) => {
    const list = await call('span_search')
    assert.equal(list.engine, 'meilisearch')
    assert.equal(list.total, 1)
    assert.equal((await call('span_search', { query: 'cutover' })).items[0].snippet, 'Quarterly cutover')
    const text = await call('span_search', { query: 'type:project "Project brief"', scope: 'all' })
    assert.equal(text.items[0].snippet, 'Project brief')
    assert.equal(text.knowledge.total, 0)
    assert.deepEqual(await call('span_search', { query: 'type:project "Project brief"', scope: 'all' }), text)
    for (const query of ['Confidential', 'follow-up']) {
      const blocked = await call('span_search', { query, scope: 'all' })
      assert.equal(blocked.total + blocked.knowledge.total, 0)
    }
    for (const args of [
      { scope: 'other' },
      { query: 'is:open is:closed' },
      { query: 'updated:0d' },
      { query: 'type:person' },
      { query: 'after:today before:yesterday' },
      { query: 'domain:Delivery' },
      { query: 'status:completed', status: 'Planned' },
      { query: 'type:task', kind: 'project' },
      { scope: 'knowledge', project_id: 'p' },
      { query: 'updated:7d after:1d' },
      { recent: Array(21).fill('p') },
    ])
      await call('span_search', args, true)
    assert.equal(list.items[0].title, 'Migration')
    assert.equal(list.items[0].description, undefined)
    assert.equal((await call('span_get_record', { id: 'p' })).record.description, 'Project brief')
    await call('span_get_record', { id: 'hidden' }, true)
    await call('span_get_record', { id: 'private' }, true)
    await call('span_search', { workspace: 'personal' }, true)
    await call('span_search', { limit: 26 }, true)
    await call('span_create_task', { revision: 3, title: 'No permission' }, true)
  })
  let id
  await connect(database, 'example', true, async (call) => {
    const create = { title: 'Check rollback', revision: 3, project_id: 'p', due: '2027-01-02' }
    await call('span_create_task', { ...create, owner: 'private' }, true)
    await call('span_set_task_status', { id: 'hidden', revision: 3, status: 'Completed' }, true)
    const saved = await call('span_create_task', create)
    id = saved.record.id
    assert.equal(saved.revision, 4)
    assert.equal(saved.record.projectId, 'p')
    await call('span_create_task', create, true)
    await call('span_set_task_status', { id, revision: 3, status: 'Completed' }, true)
    const changed = await call('span_set_task_status', { id, revision: 4, status: 'Completed' })
    assert.equal(changed.record.status, 'Completed')
    const result = await call('span_search', {
      query: 'ROLLBACK',
      kind: 'task',
      project_id: 'p',
      status: 'Completed',
    })
    assert.equal(result.total, 1)
    assert.equal(result.items[0].id, id)
    const filtered = await call('span_search', {
      query: 'project:Migration type:task is:closed status:completed updated:7d',
      newest: true,
    })
    assert.equal(filtered.items[0].id, id)
    const graph = await call('span_search', {
      scope: 'knowledge',
      query: 'domain:delivery type:project rollback',
    })
    assert.equal(graph.items[0].title, 'Migration')
    assert.match(graph.items[0].snippet, /Includes Check rollback/)
    assert.match(graph.items[0].href, /^#\/knowledge/)
    assert.equal(graph.total, 1)
    assert.equal((await call('span_search', { query: 'is:open type:task' })).total, 0)
    const both = await call('span_search', { scope: 'all', query: 'rollback' })
    assert.equal(both.items[0].id, id)
    assert.equal(both.knowledge.total, 2)
    assert.equal(both.revision, 5)
  })
  if (process.env.SPAN_TEST_CHAT)
    execFileSync(
      'cargo',
      [
        'test',
        '--manifest-path',
        'backend/Cargo.toml',
        '--locked',
        'mcp::chat::tests::chat_search_pages',
        '--',
        '--ignored',
        '--exact',
      ],
      { stdio: 'inherit', env: { ...process.env, WORKSPACE_TEST_DB: database } },
    )
  await restart()
  await connect(database, 'example', false, async (call) => {
    assert.equal((await call('span_get_record', { id })).record.status, 'Completed')
  })
  for (const space of ['ic-example', 'ic', 'personal'])
    await connect(database, space, false, async (call) => {
      assert.equal((await call('span_search')).total, 0)
    })
  await post('documents', 5, {
    id: 'guide',
    title: 'Guide',
    body:
      'Garden maintenance and watering schedules. '.repeat(61) +
      'Bank card checkout declined. Payment processing failed. '.repeat(8),
  })
  await connect(database, 'example', false, async (call) => {
    const result = await call('span_search', { query: 'type:document "payment processing failed"' })
    assert.match(result.items[0].snippet, /Payment processing failed/)
    assert.ok(result.items[0].snippet.length < 180)
    assert.doesNotMatch(
      JSON.stringify(result),
      /_vectors|passages|description|Garden maintenance and watering schedules. Garden/,
    )
    if (process.env.SPAN_TEST_EMBEDDINGS) {
      const related = await call('span_search', {
        query: 'credit transaction failure',
        related: true,
        kind: 'document',
      })
      assert.equal(related.related, true)
      assert.match(related.items[0].snippet, /Bank card checkout declined/)
      assert.doesNotMatch(JSON.stringify(related), /_vectors|passages/)
    }
  })
  const data = exampleData()
  for (const kind of ['link', 'document', 'report']) {
    data.items.push({
      ...draftItem(kind),
      id: 'test-' + kind,
      updated: 1,
      title: 'Synthetic ' + kind,
      body: kind === 'link' ? 'https://example.org/' : 'Fixture',
    })
  }
  const seed = await fetch(base.replace('example', 'personal') + '/imports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'If-Match': '"0"' },
    body: JSON.stringify(data),
  })
  assert.equal(seed.status, 200, await seed.text())
  assert.equal((await request({}, '"0"')).status, 412)
  assert.equal((await request({ workspace: 'example' })).status, 422)
  assert.equal((await request({ knowledge: { rows: [] } })).status, 422)
  assert.equal((await fetch(endpoint)).status, 405)
  const timings = { indexing: [], records: [], knowledge: [], all: [] }
  for (const scope of ['records', 'knowledge', 'all']) {
    for (let i = 0; i < 16; i++) {
      const start = performance.now()
      const response = await request({
        scope,
        query: ['checkout', 'ledger', 'deployment', 'migration'][i % 4],
        limit: 5,
      })
      const data = await response.json()
      timings[response.status === 202 ? 'indexing' : scope].push(performance.now() - start)
      assert.equal(response.headers.get('etag'), '"' + data.revision + '"')
      if (response.status === 202) {
        assert.ok(timings.indexing.length < 150)
        i--
        await new Promise((r) => setTimeout(r, 50))
        continue
      }
      assert.equal(response.status, 200)
      assert.equal(data.scope, scope)
      assert.equal(data.workspace, 'personal')
      if (scope === 'all') assert.ok(data.knowledge.items.length <= 5)
      assert.ok(data.items.length <= 5)
    }
  }
  for (const [name, values] of Object.entries(timings)) {
    if (!values.length) continue
    values.sort((a, b) => a - b)
    console.log(
      'search/mcp',
      name,
      'n=' + values.length,
      'p50/p95/max ms',
      ...[0.5, 0.95, 1].map((p) => values[Math.ceil(values.length * p) - 1].toFixed(1)),
      'misses=' + values.filter((t) => t >= 200).length,
    )
    assert.ok(values.at(-1) < 200)
  }
  await connect(database, 'personal', false, async (call) => {
    const allowed = reportable(data.items)
    const all = await call('span_search', { limit: 25 })
    assert.equal(all.total, allowed.length)
    assert.equal(all.hasMore, true)
    assert.deepEqual((await call('span_search', { offset: 5, limit: 4 })).items, all.items.slice(5, 9))
    assert.equal((await call('span_search', { query: 'example.org', kind: 'link' })).total, 0)
    const times = { span_search: [], span_get_record: [] }
    const measure = async (name, params) => {
      const start = performance.now()
      const result = await call(name, params)
      times[name].push(performance.now() - start)
      return result
    }
    for (const kind of kinds) {
      const row = allowed.find((r) => r.kind === kind)
      if (!row) {
        assert.ok(
          ['candidate', 'position', 'growth', 'report', 'person', 'delegation', 'pulse'].includes(kind),
          kind,
        )
        await call('span_get_record', { id: data.items.find((r) => r.kind === kind).id }, true)
        continue
      }
      const key = kind === 'issue' ? 'task' : kind === 'strategy' ? 'initiative' : kind
      const results = await measure('span_search', { kind: key, query: row.id })
      const href = '#/' + routeFor(row, readRoute('#/home').page)
      assert.ok(
        results.items.some((item) => item.id === row.id && item.href === href),
        kind,
      )
      const { record, relationships } = await measure('span_get_record', { id: row.id })
      assert.equal(record.kind, key)
      assert.equal(record.href, href)
      assert.ok(relationships.links.length <= 24)
      for (const link of relationships.links) {
        assert.ok(link.from === row.id || link.to === row.id)
        assert.ok(allowed.some((r) => r.id === link.neighbor.id))
      }
      // A public document title can include the word Runbook.
      assert.doesNotMatch(JSON.stringify(record), /"(?:repository|runbook|cvPdf|feedback)"\s*:|https:/i)
    }
    const ledger = await call('span_get_record', { id: 'ops-ledger' })
    assert.ok(ledger.relationships.links.some((l) => l.relation === 'dependsOn' && l.to === 'ops-ledger'))
    for (const [name, t] of Object.entries(times)) {
      t.sort((a, b) => a - b)
      assert.equal(t.length, 16)
      console.log(
        name,
        'n=' + t.length,
        'p50/p95/max ms',
        ...[0.5, 0.95, 1].map((p) => t[Math.ceil(t.length * p) - 1].toFixed(1)),
        'misses=' + t.filter((n) => n >= 200).length,
      )
      assert.ok(t.at(-1) < 200)
    }
  })
  console.log(
    'Span MCP stdio discovery, privacy, capability checks, filters, writes, stale revisions, restart and workspace isolation passed.',
  )
})
