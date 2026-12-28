import test from 'node:test'
import assert from 'node:assert/strict'
import { parseChart } from '../src/design-system/replies/chart.ts'
import { parseComponent, fencedComponent } from '../src/design-system/replies/components.ts'
import { toolSummary, groupSummary } from '../src/design-system/replies/toolSummary.ts'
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
  const body = [{ status: 'thinking' }, { response }, { done: true }]
    .map((e) => JSON.stringify(e) + '\n')
    .join('')
  const res = new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })
  for await (const _ of answerText(res, {
    onActivity: (s) => activity.push(s),
    onResponse: (r) => results.push(r),
  }))
    assert.fail('Unexpected prose')
  assert.deepEqual(activity, ['thinking'])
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
  assert.equal(search.text, 'span_search · Completed')
  assert.equal(groupSummary([search, read]), 'Ran 2 tools')
  assert.equal(groupSummary([search, read, failed]), 'Ran 2 tools · 1 failed')
  assert.equal(groupSummary([edit, edit, command, failed]), 'Edited 1 file, ran 1 command · 1 failed')
  assert.equal(label('span_search', {}, { status: 'running' }, true).text, 'span_search · Running')
  assert.match(label('span_search', {}, { status: 'running' }).text, /Stopped/)
})
