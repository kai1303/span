import assert from 'node:assert/strict'
import test from 'node:test'
import { composeMessage } from '../src/design-system/corner/agent.ts'
import { identifier } from '../src/editor/identifier.ts'
import { agentContext, localReply, readingSource } from '../src/shell/agentContext.ts'
import { pages, readRoute, routeFor } from '../src/shell/navigation.ts'
import { draftItem, kinds } from '../src/workspace.ts'

const record = (kind, id) => ({ ...draftItem(kind), id, title: 'Title of ' + id })
const source = (hash, items = []) => {
  const { page, id } = readRoute(hash)
  return { page, id, item: items.find((row) => row.id === id), items, today: '2026-12-26' }
}

test('the agent follows every page across all seven domains and Extensions', () => {
  const groups = new Set(pages.map((p) => p.group))
  assert.ok(groups.delete('Extensions'))
  assert.equal(groups.size, 7)
  for (const page of pages) {
    const href = '#/' + page.key
    const context = agentContext(source(href))
    assert.equal(context.id, page.group)
    assert.equal(context.title, page.label)
    assert.equal(context.href, href)
    assert.equal(context.mention, page.label)
  }
})

test('record context supersedes the origin page and links to the full ID for every kind', () => {
  for (const kind of kinds) {
    const row = record(kind, '12345678-abc')
    const href = '#/' + routeFor(row, pages[0])
    const context = agentContext(source(href, [row]))
    assert.equal(context.id, identifier(row))
    assert.equal(context.title, row.title)
    assert.equal(context.href, href)
  }
  assert.equal(agentContext(source('#/tasks/missing')), undefined)
})

test('graph questions link to people without attaching their private profile', () => {
  const person = record('person', 'maya')
  const graph = source('#/knowledge', [person])
  const graphNode = { id: person.id, label: 'Maya', page: graph.page }
  const pinned = readingSource({ ...graph, graphNode })
  assert.equal(pinned.item, undefined)
  assert.deepEqual(pinned.view.rows, [])
  assert.equal(agentContext(pinned).href, '#/team/maya')
  assert.equal(agentContext({ ...pinned, items: [] }).href, '#/knowledge')
})

test('a sent message keeps its own record and reply across edits and route changes', () => {
  const row = record('issue', 'review')
  const ticket = source('#/tasks/review', [row])
  const draft = { text: 'Summary', context: true }
  const sent = composeMessage(draft, agentContext(ticket), (text) => localReply(ticket, text))
  row.title = 'Revised'
  assert.equal(agentContext(ticket).title, 'Revised')
  const next = composeMessage(draft, agentContext(source('#/roadmap')))
  assert.equal(next.context.title, 'Roadmap')
  assert.equal(sent.context.title, 'Title of review')
  assert.match(sent.reply, /Title of review/)
  assert.equal(sent.context.href, '#/tasks/review')
})

test('removing context prevents both attachment and lookup', () => {
  const scope = agentContext(source('#/team'))
  for (const [context, enabled] of [
    [scope, false],
    [undefined, true],
  ]) {
    const sent = composeMessage({ text: 'Summary', context: enabled }, context, () =>
      assert.fail('read detached context'),
    )
    assert.equal(sent.context, undefined)
    assert.equal(sent.reply, undefined)
  }
})

test('local shortcuts use the current collection or direct relations only', () => {
  const project = record('project', 'migration')
  const task = { ...record('issue', 'review'), projectId: project.id }
  const other = record('risk', 'unrelated')
  const items = [task, project, other]
  assert.equal(localReply(source('#/tasks', items), 'Recent items'), 'TASK-REVIEW · Title of review')
  assert.equal(
    localReply(source('#/tasks/review', items), 'Related items'),
    'PROJECT-MIGRATIO · Title of migration',
  )
})

test('profile context follows the member and selected tab without mixing private notes', () => {
  const person = record('person', 'maya')
  const note = { ...record('growth', 'good'), category: 'Feedback', people: ['maya'] }
  const other = { ...record('growth', 'private'), category: 'Feedback', people: ['leo'] }
  const href = '#/team/maya?tab=feedback'
  const profile = source(href, [person, note, other])
  assert.equal(agentContext(profile).href, href)
  assert.match(agentContext(profile).title, /maya · Feedback/)
  assert.equal(localReply(profile, 'Related items'), 'GROWTH-GOOD · Title of good')
})
