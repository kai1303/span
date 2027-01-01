// Optional live run uses the isolated Rust API and sends only synthetic evidence to Codex.
import { knowledgeIndex } from '../src/domains/workspace/knowledgeIndex.ts'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { requestBody, answerText } from '../src/shell/agentClient.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { scaleData } from './knowledge-scale-data.mjs'

const live = process.env.LIVE_CODEX === '1'
async function run() {
  const {
    data: { items },
    today,
    claims,
    development,
    cases,
  } = scaleData(10000)
  const source = {
    projectKnowledge: knowledgeIndex(),
    items,
    today,
    claims,
    development,
    page: readRoute('#/knowledge').page,
  }
  const report = []
  for (const requirement of ['REQ-00001', 'REQ-10000', 'REQ-01225', 'REQ-09999']) {
    const expected = cases.find((c) => c.requirement === requirement)
    const question =
      'Did ' +
      requirement +
      ' ship to production? Give the exact pull request, test result and deployment environment if known. Cite the evidence. Answer in at most three sentences.'
    const start = performance.now()
    const body = requestBody(source, { question, attached: true, history: [] }, 'codex')
    const retrievalMs = Math.round(performance.now() - start)
    const { graphTrace, knowledge, records } = body.context
    if (!expected) {
      assert.equal(graphTrace.unavailable, true)
      assert.equal(records.length, 0)
      assert.equal(knowledge.length, 0)
      console.log(requirement, 'No matching evidence')
    } else {
      assert.equal(graphTrace.origin.title, requirement)
      assert.deepEqual(
        graphTrace.path.filter((e) => e.relation === 'mergedAs').map((e) => [e.from.title, e.to.title]),
        [[expected.ref, expected.sha]],
      )
      assert.ok(
        graphTrace.path.some(
          (e) =>
            e.from.title === expected.run && e.relation === (expected.failed ? 'failedTest' : 'passedTest'),
        ),
      )
      assert.deepEqual(
        records.filter((r) => r.environment).map((r) => r.environment),
        expected.failed ? [] : [expected.environment],
      )
      assert.ok(knowledge.some((c) => c.quote === expected.ref + ' implements ' + requirement + '.'))
      console.log(
        requirement,
        expected.ref,
        expected.failed ? 'failed' : expected.environment,
        retrievalMs + 'ms local',
        JSON.stringify(body.context).length + ' chars',
      )
    }
    if (!live) continue
    const sent = performance.now()
    const response = await fetch('http://127.0.0.1:5188/api/v1/workspaces/example/answers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(100000),
    })
    let answer = ''
    for await (const text of answerText(response)) answer += text
    const generationMs = Math.round(performance.now() - sent)
    console.log(generationMs + 'ms live', answer)
    report.push({ question, retrievalMs, generationMs, answer, context: body.context })
    assert.doesNotMatch(answer, /\[REQ-\d+\]\(/i)
    for (const [, href] of answer.matchAll(/\]\((#\/[^)]+)\)/g))
      assert.ok(JSON.stringify(body.context).includes(href))
    if (!expected) {
      assert.doesNotMatch(answer, /span-fixture|rollout \d+|QA \d+/i)
      assert.match(
        answer,
        /unknown|cannot|can't|couldn.t|no (?:matching |available )?(?:evidence|data|record)|unavailable|unable|not (?:shown|available|provided|enough)|don.t have/i,
      )
      continue
    }
    assert.ok(answer.includes(expected.ref), answer)
    assert.match(answer, expected.failed ? /fail/i : /pass/i)
    if (!expected.failed) assert.ok(answer.toLowerCase().includes(expected.environment.toLowerCase()))
  }
  if (live && process.env.DUMP_DIR)
    await writeFile(
      process.env.DUMP_DIR + '/agent-results.json',
      JSON.stringify({ synthetic: true, changes: 10000, report }, null, 2),
    )
}
if (live) await isolatedWorkspace(run)
else await run()
