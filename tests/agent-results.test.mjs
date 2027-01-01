import test from 'node:test'
import assert from 'node:assert/strict'
import { parseChart } from '../src/design-system/replies/chart.ts'
import { parseComponent, fencedComponent } from '../src/design-system/replies/components.ts'
import { toolSummary, groupSummary, currentTool } from '../src/design-system/replies/toolSummary.ts'
import { responseBlocks, parseResponse } from '../src/design-system/replies/response.ts'
import { exampleResponse, chartExamples } from '../src/design-system/corner/resultExamples.ts'
import { answerText } from '../src/shell/agentClient.ts'
import { patchLines } from '../src/design-system/replies/code/patch-lines.ts'
import { waffleCounts } from '../src/design-system/replies/charts/geometry.ts'

test('accept all 11 Space charts as widgets and fences and validate series semantics', () => {
  const specs = chartExamples().components.map((c) => c.data.content)
  assert.equal(new Set(specs.map((c) => c.chartType)).size, 11)
  for (const spec of specs) assert.deepEqual(parseChart(JSON.stringify(spec)), spec)
  const spec = specs.find((c) => c.chartType === 'funnel')
  assert.equal(parseChart(JSON.stringify({ ...spec, data: [...spec.data].reverse() })), undefined)
  assert.equal(parseChart(JSON.stringify({ ...spec, chartType: 'difference' })), undefined)
  assert.equal(
    waffleCounts([1, 1, 1]).reduce((a, b) => a + b),
    100,
  )
})
test('structured blocks respect order, group adjacent tools and append unlisted components once', () => {
  const response = exampleResponse()
  const blocks = responseBlocks(response)
  assert.equal(blocks[0].type, 'message')
  assert.equal(blocks[1].tools.length, 2)
  assert.deepEqual(
    blocks.slice(2).map((b) => b.component.type),
    ['data_table', 'card', 'document_edit', 'table', 'alert', 'carousel'],
  )
  assert.throws(() => parseResponse({ ...response, tools: [...response.tools, ...response.tools] }))
  assert.throws(() =>
    parseResponse({ ...response, outputs: { actions: [{ label: 'Open', url: 'javascript:alert(1)' }] } }),
  )
})
test('activity includes only visible tools and nonempty commentary, never the answer itself', () => {
  const answer = { id: 'answer', phase: 'final_answer', text: 'Done', status: 'complete' }
  const note = { ...answer, id: 'note', phase: 'commentary', text: '   ' }
  const response = { messages: [note, answer], tools: [], components: [] }
  assert.deepEqual(responseBlocks(response, 'activity'), [])
  assert.deepEqual(responseBlocks(response, 'answer'), [{ type: 'message', message: answer }])
  note.text = 'Checking the ticket.'
  assert.deepEqual(responseBlocks(response, 'activity'), [{ type: 'message', message: note }])
  response.tools = exampleResponse().tools
  response.items = [{ type: 'message', id: answer.id }]
  assert.deepEqual(responseBlocks(response, 'activity'), [])
  response.items.push({ type: 'tool', id: response.tools[0].id })
  assert.equal(responseBlocks(response, 'activity')[0].type, 'tools')
})
test('model-authored fences cannot claim tool activity or embed an executable result', () => {
  for (const type of ['tool', 'html', 'preview', 'actions', 'fileChange'])
    assert.equal(fencedComponent(JSON.stringify({ type, title: 'x' })), undefined)
  const {
    components: [table],
  } = exampleResponse()
  assert.equal(fencedComponent(JSON.stringify(table)).rows[0][0], 10000)
  assert.throws(() => parseComponent({ ...table, rows: [[3]] }))
  assert.throws(() => parseComponent({ ...table, rows: Array(101).fill([1, 2]) }))
  assert.equal(fencedComponent('{"type":"card"'), undefined)
})
test('stream accepts validated snapshots and activity updates alongside legacy text', async () => {
  const response = exampleResponse(),
    activity = [],
    results = []
  const body = [
    { status: 'retrying' },
    { status: 'working' },
    { status: 'thinking' },
    { response },
    { done: true },
  ]
    .map((e) => JSON.stringify(e) + '\n')
    .join('')
  const res = new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
  for await (const _ of answerText(res, {
    onActivity: (s) => activity.push(s),
    onResponse: (r) => results.push(r),
  }))
    assert.fail('Unexpected prose')
  assert.deepEqual(activity, ['retrying', 'working', 'thinking'])
  assert.deepEqual(results, [response])
})
test('diff preview keeps old and new line numbers', () => {
  const lines = patchLines(exampleResponse().outputs.changes[0].patch)
  assert.equal(lines[1].kind, 'removed')
  assert.equal(lines[2].kind, 'added')
  assert.equal(lines[2].newNumber, 1)
})

test('file links resolve only to included files and support line references', async () => {
  const { locateFile } = await import('../src/design-system/replies/fileTarget.ts')
  const files = exampleResponse().outputs.files
  assert.deepEqual(locateFile(files, './export.ts#L1'), { index: 0, line: 1 })
  for (const href of ['../export.ts', '/export.ts', '%2e%2e/export.ts', 'missing.ts', 'file:///export.ts'])
    assert.equal(locateFile(files, href), undefined)
})

test('Space activity summarizes mixed tools and keeps failures and interruptions visible', () => {
  const label = (name, args, extra = {}, streaming = false) =>
    toolSummary({ name, arguments: JSON.stringify(args), status: 'completed', ...extra }, streaming)
  const search = label('span_search', {}, { mcp_logo_host: 'Span' })
  const read = label('span_get_record', {})
  const edit = label('fileChange', { changes: [{ path: 'report.md' }] })
  const command = label('shell', { command: "/bin/zsh -lc 'wc -l report.md'" })
  const failed = label('shell', { command: 'false' }, { outcome: 'failed' })
  assert.equal(edit.text, 'Edited report.md')
  assert.equal(command.text, 'Ran wc -l report.md')
  assert.equal(search.text, 'Searched Span')
  assert.equal(groupSummary([search, read]), 'Ran 2 tools')
  assert.equal(groupSummary([search, read, failed]), 'Ran 2 tools · 1 failed')
  assert.equal(groupSummary([edit, edit, command, failed]), 'Edited 1 file, ran 1 command · 1 failed')
  assert.equal(label('span_search', {}, { status: 'running' }, true).text, 'Searching Span')
  assert.match(label('span_search', {}, { status: 'running' }).text, /Stopped/)
})

test('earlier tool groups summarize live and completed actions separately', () => {
  const row = (name, status = 'completed') => toolSummary({ name, arguments: '{}', status }, true)
  assert.equal(
    groupSummary([row('list_files'), row('list_directory'), row('shell'), row('shell', 'running')]),
    'Listed 2 directories, ran 1 command, running 1 command',
  )
  assert.equal(groupSummary([row('browser_click'), row('web_fetch')]), 'Ran 2 web actions')
})

test('Factory and MCP activity describes the action and preserves unsuccessful outcomes', () => {
  const label = (name, status = 'completed', outcome) =>
    toolSummary({ id: 'a', name, status, outcome, arguments: '{}' }, true).text
  assert.equal(label('factory_discover_context', 'running'), 'Checking tickets and repositories')
  assert.equal(label('factory_discover_context'), 'Checked tickets and repositories')
  assert.equal(label('factory_generate_spec', 'running'), 'Starting a spec draft')
  assert.equal(label('factory_generate_spec'), 'Started drafting the spec')
  assert.equal(label('factory_revise_spec'), 'Started revising the spec')
  assert.equal(label('factory_generate_tasks'), 'Started preparing tasks')
  assert.equal(label('factory_revise_spec', 'completed', 'declined'), 'Spec revision request declined')
  assert.equal(label('node_test', 'completed', 'failed'), 'Node tests failed')
  assert.equal(label('run_playwright', 'interrupted'), 'Browser tests stopped')
  assert.equal(label('get_artifact'), 'Checked the patch and test results')
  assert.equal(label('handoff'), 'Prepared a handoff')
  assert.equal(label('mcp__github__list_pull_requests'), 'Listed pull requests in GitHub')
  assert.equal(label('linear.getIssue'), 'Retrieved an issue from Linear')
  assert.equal(label('slack.search'), 'Searched Slack')
  assert.equal(label('mcp__unknown__custom_action'), 'Ran custom action')
})

test('Space tool icons distinguish directory, browser, file and check actions without changing details', () => {
  const row = (name) => toolSummary({ name, arguments: '{}', status: 'completed' }, false)
  for (const [icon, names] of Object.entries({
    list: ['list_directory', 'LS', 'list_files'],
    read: ['read_file', 'read_multiple_files', 'view_image'],
    search: ['search_files', 'grep_search', 'Glob'],
    edit: ['apply_patch', 'fileChange', 'MultiEdit', 'create_directory'],
    web: ['webSearch', 'browser_click', 'web_fetch', 'run_playwright'],
    shell: ['Bash', 'shell', 'node_test', 'npm_test'],
    other: ['handoff'],
  })) {
    for (const name of names) assert.equal(row(name).icon, icon, name)
  }
  assert.equal(row('node_test').kind, 'other')
})

test('MCP tool icons use bundled provider marks and never request a supplied URL', () => {
  const row = (name, host) =>
    toolSummary({ name, mcp_logo_host: host, arguments: '{}', status: 'completed' }, false)
  assert.equal(row('factory_discover_context').provider.id, 'span')
  assert.equal(row('span_search', 'Span').provider.id, 'span')
  assert.equal(row('mcp__github__issues').provider.id, 'github')
  assert.equal(row('google_calendar.list').provider.id, 'googlecalendar')
  assert.equal(row('call_tool', 'mcp.linear.app').provider.id, 'linear')
  assert.equal(row('mcp__jira__list').provider.id, 'atlassian')
  assert.equal(row('mcp__slack__list').provider.id, 'slack')
  assert.equal(row('shell').provider, undefined)
  for (const name of ['mcp__warehouse__read', 'warehouse.read_data', 'readData', 'read_data']) {
    assert.equal(row(name).icon, 'database')
  }
  assert.equal(row('mcp__warehouse__read').kind, 'connector')
  assert.equal(row('mcp__github__read').provider.id, 'github')
  assert.equal(row('read').icon, 'read')
  for (const tool of [
    row('mcp__unlisted__list'),
    row('call_tool'),
    row('mcp__github__issues', 'unknown'),
    row('call_tool', 'https://example.org/image.svg'),
    row('call_tool', 'mcp.linear.app.example.org'),
  ]) {
    assert.equal(tool.icon, 'connector')
    assert.equal(tool.provider.mask, '')
  }
})

test('tool motion follows an active call and stops for any terminal outcome or restored chat', () => {
  const active = (status, outcome, streaming = true) =>
    toolSummary({ name: 'read_file', arguments: '{}', status, outcome }, streaming).running
  assert.equal(active('calling'), true)
  assert.equal(active('running'), true)
  for (const outcome of ['failed', 'stopped', 'declined', 'success']) {
    assert.equal(active('running', outcome), false)
  }
  assert.equal(active('completed'), false)
  assert.equal(active('interrupted'), false)
  assert.equal(active('running', undefined, false), false)
})

test('compact progress follows the newest unfinished tool even when calls end out of order', () => {
  const read = { name: 'read_file', arguments: '{}', status: 'running' }
  const shell = { name: 'shell', arguments: '{}', status: 'calling' }
  const tools = [read, shell, { ...read, status: 'completed' }]
  assert.equal(currentTool(tools), shell)
  shell.outcome = 'success'
  assert.equal(currentTool(tools), read)
  read.status = 'interrupted'
  assert.equal(currentTool(tools), undefined)
})

test('plain reply fallback hides finished and streaming Mermaid but keeps other code', async () => {
  const { plainReply } = await import('../src/design-system/replies/plainReply.ts')
  const code = '```ts\nconst total = 2\n```'
  const fallback = 'Couldn’t display this diagram.'
  assert.equal(
    plainReply(
      ['Before', '```mermaid', 'flowchart TD', 'A --> B', '```', code, '~~~Mermaid', 'partial'].join('\n'),
    ),
    ['Before', fallback, code, fallback].join('\n'),
  )
})

test('retry countdown stays transient and a resumed stream delivers one answer', async () => {
  const notices = []
  const stream = [
    { status: 'retrying', retryAfterSeconds: '60', attempt: 1, limit: 3 },
    { status: 'retrying', retryAfterSeconds: 60, attempt: 2, limit: 3 },
    { status: 'working' },
    { text: 'One answer' },
    { done: true },
  ]
  const res = new Response(stream.map((event) => JSON.stringify(event) + '\n').join(''), {
    headers: { 'content-type': 'application/x-ndjson' },
  })
  const before = Date.now()
  const reply = []
  for await (const token of answerText(res, { onActivity: (_, retry) => notices.push(retry) }))
    reply.push(token)
  assert.deepEqual(reply, ['One answer'])
  const { until } = notices[1]
  assert.ok(until >= before + 60000 && until <= Date.now() + 60000)
  assert.deepEqual(notices, [undefined, { until, attempt: 2, limit: 3 }, undefined])
})

test('batch reads count distinct delivered files and preserve partial outcomes after reload', () => {
  const tool = {
    name: 'read_file',
    status: 'completed',
    arguments: JSON.stringify({
      path: 'a.ts',
      endLine: 10,
      also: [{ path: 'a.ts', startLine: 8, endLine: 17 }, { path: 'b.ts' }, { path: 'c.ts' }],
    }),
    result: JSON.stringify({ excerpts: ['Read', 'Reused', 'Read', 'Deferred'], bytes: 520 }),
  }
  const row = toolSummary(tool, false)
  assert.equal(row.text, 'Read 3 of 4 excerpts')
  assert.equal(row.excerpts[1].range, 'L8–17')
  assert.equal(row.excerpts[3].state, 'Deferred')
  assert.equal(groupSummary([row]), 'Read 2 files')
  assert.equal(toolSummary({ ...tool, result: undefined, status: 'running' }, true).text, 'Reading 4 excerpts')
})
