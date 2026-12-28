import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import * as model from '../src/domains/delivery/capacity/suggestions.ts'

const ticket = (id, patch = {}) => ({
  ...draftItem('issue'),
  id,
  projectId: 'payments',
  title: 'Retry failed callbacks',
  status: 'Completed',
  completedAt: 400,
  ...patch,
})
const target = ticket('next', { status: 'Planned', completedAt: undefined, title: 'Replay failed callbacks' })
const estimate = (id, patch = {}) => ({
  id,
  owner: 'A',
  reviewer: 'B',
  mode: 'assisted',
  build: 4,
  review: 1,
  ...patch,
})
const report = (updated, ...work) => ({
  ...draftItem('report'),
  updated,
  capacityPlan: { start: '2026-12-01', weeks: 2, buffer: 0, team: [], work },
})
const suggest = (...items) => model.suggestions([target, ...items])(target)
test('one completed ticket contributes once using its latest complete saved workflow', () => {
  const { assisted, delegated } = suggest(
    ticket('a'),
    ticket('b'),
    ticket('c'),
    ticket('d'),
    report(
      100,
      estimate('a', { build: 1 }),
      estimate('b', { build: 8, review: 2 }),
      estimate('c', { build: 90 }),
      estimate('d', { mode: 'delegated', prep: 1, verify: 2, runtime: 4 }),
    ),
    report(200, estimate('a', { build: 6 })),
    report(500, estimate('b', { build: 99 })),
  )
  assert.equal(assisted.sources.length, 3)
  assert.deepEqual(assisted.values, { build: 8, review: 1 })
  assert.deepEqual(delegated.values, { prep: 1, verify: 2, runtime: 4 })
  assert.equal(delegated.sources.length, 1)
})
test('private, canceled, open, orphaned, unestimated and unrelated tickets cannot provide hours', () => {
  const rows = [
    ticket('private', { sourceId: 'meeting' }),
    ticket('orphan', { sourceId: 'deleted' }),
    ticket('open', { status: 'In Progress' }),
    ticket('closed', { status: 'Canceled' }),
    ticket('other', { title: 'Upgrade database' }),
    ticket('missing'),
    ticket('bad'),
    ticket('wrong', { kind: 'commitment' }),
  ]
  const result = suggest(
    ...rows,
    ticket('meeting', { kind: 'meeting', category: '1:1' }),
    ticket('bare', { minutes: 30 }),
    report(
      100,
      ...rows.map((r) =>
        estimate(
          r.id,
          r.id === 'missing'
            ? { build: undefined }
            : r.id === 'bad'
              ? { mode: 'delegated', prep: 1, verify: 0, runtime: 3 }
              : {},
        ),
      ),
    ),
  )
  assert.deepEqual(result, {})
})
test('same-project labels or a distinctive shared title can match without exposing notes', () => {
  const related = ticket('one', { title: 'Update gateways', labels: ['WEBHOOK'], body: 'private details' })
  const labelTarget = { ...target, labels: ['webhook'] }
  const match = model.suggestions([related, labelTarget, report(1, estimate('one'))])(labelTarget)
  assert.equal(match.assisted.sources[0].title, related.title)
  assert.ok(!JSON.stringify(match).includes('private details'))
  const cross = suggest(ticket('two', { projectId: 'other' }), report(1, estimate('two')))
  assert.equal(cross.assisted.sources.length, 1)
})
test('suggested hours affect only missing draft fields and leave existing manual hours untouched', () => {
  const suggestions = suggest(ticket('a'), report(1, estimate('a')))
  const row = estimate('next', { build: undefined, review: 0, owner: 'pat', prep: 2 })
  assert.deepEqual(model.suggestedFields(row, suggestions), { build: 4 })
  assert.equal(row.build, undefined)
  assert.deepEqual(model.suggestedFields({ ...row, mode: 'delegated' }, suggestions), {})
  assert.deepEqual(model.suggestedFields({ ...row, build: 5 }, suggestions), {})
})
