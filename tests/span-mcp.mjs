// Real stdio handshake, tools and REST persistence. Only the isolated test API is used.
import { exampleData } from '../src/domains/workspace/sample.ts'
import { draftItem, kinds } from '../src/workspace.ts'
import { reportable } from '../src/domains/insights/privacy.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { spawn } from 'node:child_process'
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
    await check(call)
  } finally {
    clearTimeout(timeout)
    child.stdin.end()
    child.kill()
  }
}
await isolatedWorkspace(async (restart, database) => {
  const base = 'http://127.0.0.1:5188/api/v1/workspaces/example'
  const post = async (path, revision, body) => {
    const res = await fetch(base + '/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'if-match': '"' + revision + '"' },
      body: JSON.stringify(body),
    })
    assert.equal(res.status, 201)
  }
  await post('projects', 0, { id: 'p', title: 'Migration', body: 'Project brief' })
  await post('people', 1, { id: 'private', title: 'Confidential' })
  await post('tasks', 2, { id: 'hidden', title: 'Private follow-up', sourceId: 'private' })
  await connect(database, 'example', false, async (call) => {
    const list = await call('span_search')
    assert.equal(list.total, 1)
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
  })
  await restart()
  await connect(database, 'example', false, async (call) => {
    assert.equal((await call('span_get_record', { id })).record.status, 'Completed')
  })
  for (const space of ['ic-example', 'ic', 'personal'])
    await connect(database, space, false, async (call) => {
      assert.equal((await call('span_search')).total, 0)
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
  await connect(database, 'personal', false, async (call) => {
    const allowed = reportable(data.items)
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
      assert.doesNotMatch(JSON.stringify(record), /repository|runbook|https:|cvPdf|feedback/i)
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
