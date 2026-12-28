// Opt-in. Exercise Span's actual Codex chat bridge with an isolated example database.
import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { answerText, requestBody } from '../src/shell/agentClient.ts'
import { readRoute } from '../src/shell/navigation.ts'

const endpoint = 'http://127.0.0.1:5188/api/v1/workspaces/example'
await isolatedWorkspace(async () => {
  const data = exampleData()
  const headers = { 'Content-Type': 'application/json' }
  const seed = await fetch(endpoint + '/imports', {
    method: 'POST',
    headers: { ...headers, 'If-Match': '"0"' },
    body: JSON.stringify(data),
  })
  assert.equal(seed.status, 200)
  const incident = data.items.find((r) => r.id === 'ops-incident-23')
  const expected = data.items.find((r) => r.id === incident.incident.causedBy)
  const input = {
    agent: 'codex',
    spanMcp: true,
    question:
      'Use span_search to locate the incident with exact ID ops-incident-23, then span_get_record for its directed links. Which deployment caused it? Give the title and cite its exact Span href. Do not change anything.',
  }
  const check = async (request, match, tools) => {
    const start = performance.now()
    const response = await fetch(endpoint + '/answers', {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(105000),
    })
    const latency = performance.now() - start
    const used = new Set()
    let answer = '',
      proposal
    for await (const s of answerText(response, {
      onResponse: (r) => {
        proposal = r.recordProposal ?? proposal
        r.tools.forEach((t) => used.add(t.name))
      },
    }))
      answer += s
    console.log({
      headersMs: Math.round(latency),
      totalMs: Math.round(performance.now() - start),
      tools: [...used],
      matched: match(answer),
    })
    assert.ok(latency < 200)
    assert.ok(match(answer), 'The answer must include the expected synthetic evidence.')
    for (const tool of tools) assert.ok(used.has(tool), tool)
    return proposal
  }
  await check(input, (a) => a.includes('#/deployments/' + expected.id) && a.includes(expected.title), [
    'span_search',
    'span_get_record',
  ])
  const { page } = readRoute('#/knowledge')
  const source = {
    items: data.items,
    page,
    today: '2026-12-27',
    view: {
      page: 'knowledge',
      layout: 'Path',
      trace: { from: 'migrate', to: 'ops-ledger', mode: 'Path', people: true },
    },
  }
  const message = requestBody(
    source,
    {
      attached: true,
      history: [],
      question:
        'Explain the two steps in the selected path using the provided evidence. Name the common owner. Do not change anything.',
    },
    'codex',
  )
  await check(
    message,
    (a) => a.includes('Leo Tran') && a.includes('Ledger') && a.includes('Payment migration'),
    [],
  )
  const proposal = await check(
    {
      ...input,
      question:
        'Use span_get_record on ops-ledger then span_draft_record_update to propose renaming the Ledger service to Ledger Core. Prepare a preview only. Do not save.',
    },
    (a) => a.includes('Ledger Core'),
    ['span_get_record', 'span_draft_record_update'],
  )
  assert.deepEqual(proposal, {
    workspace: 'example',
    revision: 1,
    id: 'ops-ledger',
    kind: 'service',
    patch: { title: 'Ledger Core' },
  })
  assert.equal((await (await fetch(endpoint)).json()).revision, 1)
})
