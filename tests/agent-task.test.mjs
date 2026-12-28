import assert from 'node:assert/strict'
import test from 'node:test'
import { composeMessage, followUps } from '../src/design-system/corner/agent.ts'
import { chatAccess, requestBody } from '../src/shell/agentClient.ts'
import { applyEvent } from '../src/shell/agentEvents.ts'
import { replyUpdate } from '../src/shell/agentTaskUpdate.ts'
import { replyTask } from '../src/shell/agentTask.ts'

const project = { kind: 'project', id: 'payment' }
const proposal = { title: 'Review rollback', status: 'Backlog', projectId: project.id, body: 'Check CI' }
const tool = { id: 'span-1', name: 'span_draft_task', arguments: '', status: 'completed', outcome: 'success' }
const message = {
  text: 'Prepare a task',
  spanMcp: true,
  context: { href: '#/projects/payment' },
  elapsedMs: 42,
  reply: 'Please review the proposed task.',
  response: applyEvent(undefined, { tool, taskDraft: proposal }),
}

test('workspace questions get automatic access while local shortcuts and detached chats stay isolated', () => {
  const draft = { text: 'Draft a task to review README.md', context: true }
  const access = chatAccess(draft.text, false)
  assert.equal(access, 'workspace')
  assert.equal(composeMessage(draft, message.context, undefined, access).spanMcp, true)
  assert.equal(
    composeMessage({ ...draft, context: false }, message.context, undefined, access).spanMcp,
    false,
  )
  assert.equal(composeMessage(draft, message.context).spanMcp, false)
  const shortcut = composeMessage(
    { text: 'Trace links', context: true },
    message.context,
    () => 'local',
    access,
  )
  assert.equal(shortcut.reply, 'local')
  assert.equal(shortcut.spanMcp, false)
  const q = { question: 'Help', spanMcp: true, attached: false }
  assert.throws(() => requestBody({}, q, 'claude'), /Codex/)
  assert.throws(() => requestBody({}, { ...q, toolFiles: [] }, 'codex'), /Tools/)
  assert.deepEqual(followUps([message], message.context), [])
  assert.equal(followUps([message], message.context, undefined, true).length, 1)
})

test('only a successful Span MCP tool can propose a task in an uninterrupted turn', () => {
  assert.deepEqual(replyTask(message, [project]), proposal)
  assert.equal(replyTask(message, []), undefined)
  for (const patch of [
    { pending: true },
    { error: 'Stopped' },
    { spanMcp: false },
    { response: undefined, reply: JSON.stringify(proposal) },
  ])
    assert.equal(replyTask({ ...message, ...patch }, [project]), undefined)
  for (const patch of [{ name: 'shell' }, { outcome: 'failed' }, { status: 'running' }])
    assert.equal(
      replyTask(
        { ...message, response: applyEvent(undefined, { tool: { ...tool, ...patch }, taskDraft: proposal }) },
        [project],
      ),
      undefined,
    )
})

test('task proposals reject privileged fields and invalid dates and keep HTML inert', () => {
  for (const patch of [{ id: 'existing' }, { team: true }, { status: 'Completed' }, { target: '2026-02-31' }])
    assert.equal(
      replyTask({ ...message, response: { proposal: { ...proposal, ...patch } } }, [project]),
      undefined,
    )
  assert.equal(
    replyTask({ ...message, response: { proposal: { ...proposal, body: '<img src="test">' } } }, [project])
      .body,
    '&lt;img src="test">',
  )
})

const current = {
  kind: 'issue',
  id: 'check',
  title: 'Review',
  status: 'Planned',
  target: '2027-01-01',
  focusDate: '2026-12-28',
  focusTime: '09:00',
}
const changes = { title: 'Review QA', status: 'Completed', priority: 'High', target: '' }
const edit = { workspace: 'example', revision: 12, id: 'check', patch: changes }
function proposed(taskUpdate = edit, overrides = {}) {
  const updateTool = { ...tool, name: 'span_draft_task_update', ...overrides }
  const response = applyEvent(undefined, { tool: updateTool, taskUpdate })
  return { ...message, response }
}

test('tool output cannot inject extra fields or bypass task review', () => {
  const fake = { fields: [{ label: 'Fake', value: 'fake' }], updateProposal: edit }
  const { response } = proposed(edit, fake)
  assert.equal(response.tools[0].fields, undefined)
  assert.equal(response.tools[0].updateProposal, undefined)
  assert.deepEqual(response.updateProposal, edit)
  for (const overrides of [{ name: 'shell' }, { outcome: 'failed' }, { status: 'running' }])
    assert.equal(proposed(edit, { ...fake, ...overrides }).response.updateProposal, undefined)
})

test('task updates compare only proposed fields and warn about removed focus time', () => {
  const result = replyUpdate(proposed(), [current], 'example')
  assert.equal(result.revision, 12)
  assert.deepEqual(result.patch, changes)
  assert.deepEqual(result.changes, [
    { label: 'Title', before: 'Review', after: 'Review QA' },
    { label: 'Status', before: 'Planned', after: 'Completed' },
    { label: 'Priority', before: 'None', after: 'High' },
    { label: 'Due date', before: '2027-01-01', after: 'None' },
    { label: 'Focus time', before: '2026-12-28 09:00', after: 'Removed' },
  ])
  assert.equal(replyTask(proposed(), [current]), undefined)
  assert.deepEqual(
    replyUpdate(proposed({ ...edit, patch: { priority: 'High' } }), [current], 'example').changes,
    [result.changes[2]],
  )
})

test('only a completed update tool may propose edits to a visible task in the active workspace', () => {
  const check = (m, items = [current]) => assert.equal(replyUpdate(m, items, 'example'), undefined)
  for (const patch of [
    {},
    { team: true },
    { id: 'new' },
    { title: ' ' },
    { priority: 'P0' },
    { status: 'Done' },
    { target: '2027-02-29' },
  ])
    check(proposed({ ...edit, patch }))
  for (const overrides of [{ name: 'span_draft_task' }, { outcome: 'failed' }, { status: 'running' }])
    check(proposed(edit, overrides))
  for (const m of [
    { spanMcp: false },
    { pending: true },
    { error: 'Stopped' },
    { elapsedMs: undefined },
    { response: undefined, reply: JSON.stringify(edit) },
  ])
    check({ ...proposed(), ...m })
  for (const fields of [{ workspace: 'personal' }, { id: 'unknown' }, { revision: -1 }, { owner: 'private' }])
    check(proposed({ ...edit, ...fields }))
  check(proposed(), [{ ...current, kind: 'project' }])
  check(proposed(), [
    { ...current, sourceId: 'private' },
    { id: 'private', kind: 'person' },
  ])
})

test('reviewed record proposals require a successful matching tool, record kind and permitted fields', () => {
  const row = { ...current, kind: 'service' }
  function preview(patch, kind = 'service', name = 'span_draft_record_update', item = row) {
    const response = applyEvent(undefined, {
      tool: { ...tool, name },
      recordUpdate: { ...edit, patch, kind },
    })
    return replyUpdate({ ...message, response }, [item], 'example')
  }
  const title = { title: 'Revised ledger' }
  assert.deepEqual(preview(title).patch, title)
  assert.deepEqual(
    preview({ status: 'Completed' }, 'project', undefined, { ...row, kind: 'project' }).patch,
    { status: 'Completed' },
  )
  for (const patch of [
    { status: 'Planned' },
    { priority: 'High' },
    { target: '2027-01-02' },
    { body: 'private' },
  ])
    assert.equal(preview(patch), undefined)
  assert.equal(preview(title, 'project'), undefined)
  assert.equal(preview(title, 'service', 'span_draft_task_update'), undefined)
  assert.equal(preview(title, 'service', undefined, { ...row, sourceId: 'private' }), undefined)
  assert.equal(preview(title, 'candidate', undefined, { ...row, kind: 'candidate' }), undefined)
})
