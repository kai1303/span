import assert from 'node:assert/strict'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { requestBody, answerText } from '../src/shell/agentClient.ts'

const api = 'http://127.0.0.1:5186/api/v1/workspaces/example'
// Only built-in synthetic data goes to the signed-in Codex account.
const { items } = exampleData()
const today = items.find((x) => x.id === 'stand').start
const results = []
for (const [path, question] of [
  ['tasks/review', 'Which project does this task belong to and how long is it?'],
  ['team', 'What is Maya Chen’s role?'],
  ['projects/migrate', 'What is the project health and why?'],
  ['decisions', 'Who owns the staged rollout decision?'],
  ['objectives', 'What is our objective progress percentage?'],
  ['metrics', 'What is payment success compared to its goal?'],
]) {
  const { page, id } = readRoute('#/' + path)
  const source = { page, id, items, item: items.find((i) => i.id === id), today }
  const input = requestBody(source, {
    question: question + ' Answer in one short sentence.',
    attached: true,
    history: [],
  })
  const start = performance.now()
  const response = await fetch(api + '/answers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const ms = () => Math.round(performance.now() - start)
  const headers = ms()
  let firstToken,
    answer = ''
  for await (const word of answerText(response)) {
    firstToken ??= ms()
    answer += word
  }
  results.push({ path, headers, firstToken, complete: ms() })
  console.log(path, answer)
}
console.table(results)
assert.ok(results.every((row) => row.headers < 200))
