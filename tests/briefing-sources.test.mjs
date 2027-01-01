import { test } from 'node:test'
import assert from 'node:assert/strict'
import { briefingSources } from '../src/domains/workspace/home/briefingSources.ts'
import { checkActions } from '../src/domains/workspace/actionOutcomes.ts'
const slack = { id: 'slack', scope: 'private-scope', binding: 'private-binding' }
const setup = {
  selection: { allDocuments: true, documents: [], sources: [], waiting: ['slack', 'googlemeet'] },
  available: [],
  next: 1800000000,
  claims: [],
}
test('source summary distinguishes scheduled, waiting, changed and paused inputs without storing bindings', () => {
  const waiting = briefingSources(setup)
  assert.equal(waiting.waiting, 2)
  assert.equal(waiting.documents, 'All eligible documents')
  assert.equal(waiting.scheduled, setup.next)
  const pending = briefingSources({ ...setup, available: [slack] })
  assert.equal(pending.waiting, 1)
  assert.equal(pending.apps[0].status, 'Awaiting sync')
  const selected = {
    ...setup,
    selection: { sources: [slack], documents: ['private-doc'] },
    available: [slack],
  }
  const active = briefingSources(selected)
  assert.equal(active.apps[0].status, 'Selected')
  assert.equal(active.apps[1].status, 'Not selected')
  assert.equal(active.documents, '1 selected')
  assert.doesNotMatch(JSON.stringify(active), /private/)
  const changed = briefingSources({ ...selected, available: [{ ...slack, binding: 'other' }] })
  assert.equal(changed.review, true)
  assert.equal(changed.apps[0].status, 'Review selection')
  const paused = briefingSources({ ...setup, next: null, automatic: true })
  assert.equal(paused.scheduled, undefined)
  assert.equal(paused.configured, true)
  assert.equal(briefingSources({ ...setup, next: null, selection: null }).configured, false)
})
test('[documents] page sources require current explicit bindings and cannot wait for a connection', () => {
  const available = ['notion', 'confluence'].map((id) => ({ ...slack, id }))
  const summary = (sources, current = available) =>
    briefingSources({
      ...setup,
      available: current,
      selection: { ...setup.selection, sources, waiting: ['notion', 'confluence'] },
    })
  const declined = summary([])
  assert.equal(declined.waiting, 0)
  assert.deepEqual(
    declined.apps.slice(2).map(({ label, status }) => [label, status]),
    [
      ['Notion pages', 'Not selected'],
      ['Confluence Cloud pages', 'Not selected'],
    ],
  )
  const selected = summary(available)
  assert.ok(selected.apps.slice(2).every((app) => app.status === 'Selected'))
  assert.doesNotMatch(JSON.stringify(selected), /private/)
  assert.equal(summary(available, []).review, true)
  const changed = summary([{ ...available[1], scope: 'old' }])
  assert.equal(changed.apps[3].status, 'Review selection')
})

test('check uses existing graph read, excludes examples and falls back on failed refresh', async (t) => {
  const check = (space) =>
    checkActions(
      '/' + space,
      [],
      [],
      '2026-12-28',
      { missing: [], claims: [], changes: [] },
      new AbortController().signal,
    )
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, '/personal/ai-sync')
    return ++calls === 1 ? Response.json({ knowledge: setup }) : Response.json({}, { status: 503 })
  })
  assert.equal((await check('example')).sources, undefined)
  assert.equal((await check('personal')).sources.waiting, 2)
  const failed = await check('personal')
  assert.equal(failed.sources, undefined)
  assert.equal(failed.unavailable, true)
  assert.equal(calls, 2)
})
