import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../src/domains/workspace/integrationCatalog.ts'
import { planFor, suggestedTask, sources, retrySelection } from '../src/domains/workspace/syncReview.ts'
const gmail = { id: 'gmail', binding: 'current', scope: 'Inbox' }
const slack = { id: 'slack', binding: 'team', scope: 'mentions' }
const ready = { version: 8, stage: '', available: [gmail, slack] }
test('AI sync is opt-in and refuses stale, duplicate or inactive sources', () => {
  assert.equal(planFor(ready, [], false), undefined)
  assert.equal(planFor(ready, [gmail, gmail], false), undefined)
  assert.equal(planFor(ready, [{ ...gmail, scope: 'Other' }], false), undefined)
  assert.equal(planFor(ready, [{ ...slack, binding: 'previous' }], false), undefined)
  assert.equal(planFor({ ...ready, stage: 'Reading sources' }, [gmail], false), undefined)
  assert.equal(planFor(ready, [slack], true), undefined)
  assert.deepEqual(planFor(ready, [gmail], false), { version: 8, sources: [gmail], gmailText: false })
  assert.deepEqual(planFor(ready, [gmail, slack], true), {
    version: 8,
    sources: [gmail, slack],
    gmailText: true,
  })
})
test('reviewed suggestions become separate personal tasks with source links', () => {
  const task = suggestedTask({
    id: 'ai-a',
    title: 'Check release',
    kind: 'Risk',
    detail: 'Pending approval',
    evidence: [
      { app: 'github', url: 'https://github.com/demo/repo/pull/1' },
      { app: 'slack', url: '' },
    ],
  })
  assert.equal(task.kind, 'issue')
  assert.equal(task.team, false)
  assert.equal(task.id, 'ai-a')
  assert.equal(task.status, 'Backlog')
  assert.equal(task.body, 'Pending approval\n\nGitHub · https://github.com/demo/repo/pull/1\n\nSlack')
})
test('every integration can be selected for an explicit multi-source run', () => {
  assert.deepEqual(Object.keys(sources).sort(), catalog.map((c) => c.id).sort())
  const available = catalog.map(({ id, name }) => {
    assert.equal(sources[id].name, name)
    assert.ok(sources[id].detail)
    return { id, binding: 'connected', scope: 'demo' }
  })
  assert.equal(planFor({ ...ready, available }, available, false).sources.length, catalog.length)
})

test('retry uses current connections and never carries over message consent', () => {
  const run = {
    sources: [
      { app: 'gmail', error: 'Denied' },
      { app: 'slack', count: 3 },
      { app: 'gitlab', error: 'Expired' },
    ],
  }
  assert.deepEqual(retrySelection(run, ready.available), {
    selected: [gmail],
    missing: ['GitLab'],
    gmailText: false,
    calendarDetails: false,
  })
  assert.deepEqual(retrySelection({ ...run, error: 'Model unavailable' }, ready.available).selected, [
    gmail,
    slack,
  ])
  assert.deepEqual(retrySelection({ sources: [{ app: 'slack', count: 3 }] }, ready.available).selected, [
    slack,
  ])
  assert.deepEqual(retrySelection(run, []).selected, [])
})

test('editing a task preview preserves its references and the original suggestion', () => {
  const proposal = {
    id: 'ai-preview',
    title: 'Original',
    detail: 'Original detail',
    evidence: [{ app: 'github', url: 'https://github.com/demo/tools/pull/42' }],
  }
  const task = suggestedTask(proposal, { title: '  Edited ', detail: '  Revised scope  ' })
  assert.equal(task.id, proposal.id)
  assert.equal(task.title, 'Edited')
  assert.equal(task.body, 'Revised scope\n\nGitHub · https://github.com/demo/tools/pull/42')
  assert.equal(proposal.title, 'Original')
  assert.equal(proposal.detail, 'Original detail')
})

test('Calendar details are authorized only for this selection and reset on retry', () => {
  const calendar = { id: 'googlecalendar', binding: 'cal', scope: 'Selected calendars · 1' }
  const state = { ...ready, available: [calendar, gmail] }
  assert.equal(planFor(state, [gmail], false, true), undefined)
  assert.equal(planFor(state, [calendar], false).calendarDetails, undefined)
  assert.equal(planFor(state, [calendar], false, true).calendarDetails, true)
  assert.equal(planFor(state, [{ ...calendar, binding: 'old' }], false, true), undefined)
  const retried = retrySelection(
    { calendarDetails: true, sources: [{ app: calendar.id, count: 1 }] },
    state.available,
  )
  assert.equal(retried.calendarDetails, false)
  assert.deepEqual(retried.selected, [calendar])
  const task = suggestedTask({
    id: 'ai-prep',
    title: 'Prepare examples',
    kind: 'Preparation',
    detail: 'Review delivery risks',
    evidence: [{ app: calendar.id, url: 'https://calendar.google.com/calendar/event?eid=demo' }],
  })
  assert.equal(task.team, false)
  assert.match(task.body, /Google Calendar · https:/)
})
test('all four agents are selectable independently of the source', () => {
  for (const agent of ['codex', 'claude', 'gemini', 'opencode']) {
    const plan = planFor(ready, [gmail, slack], false, false, agent)
    assert.equal(plan.agent, agent)
    assert.equal(plan.gmailText, false)
    assert.equal(plan.calendarDetails, undefined)
  }
})
