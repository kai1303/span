import assert from 'node:assert/strict'
import test from 'node:test'
import { agentCards } from '../src/shell/agentCards.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { draftItem } from '../src/workspace.ts'
import { fencedComponent, parseComponent } from '../src/design-system/replies/components.ts'
import { parseResponse } from '../src/design-system/replies/response.ts'

const today = '2026-12-28'
test('agent card references are bounded, unique, local and provide no model-authored fields', () => {
  const href = '#/tasks/fix-42'
  const single = { type: 'entity', href }
  const group = { type: 'entities', hrefs: [href, '#/projects/platform'] }
  assert.deepEqual(fencedComponent(JSON.stringify(single)), { ...single, id: 'inline' })
  assert.deepEqual(
    parseResponse({ messages: [], tools: [], components: [{ id: 'cards', ...group }] }).components,
    [{ id: 'cards', ...group }],
  )
  for (const value of [
    { ...single, title: 'Fake task' },
    { ...single, status: 'Completed' },
    { ...single, href: 'javascript:bad()' },
    { ...single, href: 'https://example.org' },
    { ...single, href: '#/tasks/../team/42' },
    { ...group, hrefs: [] },
    { ...group, hrefs: [href, href] },
    { ...group, hrefs: Array.from({ length: 11 }, (_, i) => href + i) },
  ]) {
    assert.throws(() => parseComponent({ id: 'demo', ...value }))
    assert.equal(fencedComponent(JSON.stringify(value)), undefined)
  }
})

test('cards use only sent facts, never re-read hidden records or carry descriptions and comments', () => {
  const { page } = readRoute('#/tasks')
  const task = {
    ...draftItem('issue'),
    id: 'fix-42',
    title: 'Review migration',
    status: 'In Progress',
    target: today,
    priority: 'High',
    body: 'Private body',
  }
  const hidden = { ...draftItem('issue'), id: 'unselected', title: 'Unselected task' }
  const source = {
    page,
    role: 'em',
    today,
    items: [task, hidden],
    view: { page: 'tasks', layout: 'List', rows: [task] },
  }
  const question = 'Summarize this task.'
  const { context } = requestBody(source, { question, attached: true, history: [] })
  const cards = agentCards(context)
  const card = cards.get('#/tasks/fix-42')
  assert.equal(card.title, task.title)
  assert.equal(card.status, 'In Progress')
  assert.deepEqual(card.fields, [
    ['Due', 'Today'],
    ['Priority', 'High'],
  ])
  assert.doesNotMatch(JSON.stringify([...cards.values()]), /Private body|Unselected task/)
  assert.equal(agentCards(requestBody(source, { question, attached: false }).context).size, 0)
  assert.equal(
    agentCards({ today, records: [{ href: '#/hiring/candidate', title: 'Candidate', type: 'candidate' }] })
      .size,
    0,
  )
})
