import { restoreWorkflow, versionRows } from '../src/domains/workspace/workflowSnapshots.ts'
import { sampleAutomations, sampleWorkflowVersions } from '../src/domains/workspace/sampleAutomations.ts'
import test from 'node:test'
import { revise, startHistory } from '../src/domains/workspace/workflowHistory.ts'
import {
  connectionLayout,
  moveNode,
  placedNode,
  highlightedSteps,
  viewHeight,
  width,
} from '../src/design-system/connectionLayout.ts'
import { automationRoutes, overviewRoutes } from '../src/domains/workspace/automationRoutes.ts'
import assert from 'node:assert/strict'
import {
  draftAutomation,
  changeAgent,
  changeBranch,
  describe,
  templates,
  problem,
} from '../src/domains/workspace/automation.ts'

const available = ['github', 'googlecalendar', 'gmail', 'linear'].map((id) => ({
  id,
  scope: id,
  binding: 'a',
}))

test('event descriptions omit the clock and pull requests require GitHub', () => {
  const config = { ...draftAutomation('codex', available, templates[0]), frequency: 'pullRequestChanged' }
  assert.equal(problem(config, available), '')
  assert.match(problem({ ...config, sources: available.slice(1) }, available), /GitHub/)
  assert.equal(describe(config), 'Synced GitHub pull requests change')
  assert.equal(describe({ ...config, frequency: 'incidentChanged' }), 'Span incident changes')
})
test('automation templates start paused with scoped sources and no Calendar details', () => {
  assert.equal(templates.length, 5)
  for (const template of templates) {
    const draft = draftAutomation('codex', available, template)
    assert.equal(draft.enabled, false)
    assert.equal(draft.calendarDetails, false)
    assert.ok(!('gmailText' in draft))
    assert.equal(problem(draft, available), '')
  }
  assert.deepEqual(
    draftAutomation('codex', available, templates[2]).sources.map((s) => s.id),
    ['github', 'linear'],
  )
  assert.equal(describe(draftAutomation('codex', available, templates[4])), 'Fridays · 16:00')
  assert.deepEqual(draftAutomation('codex', available).sources, [])
})
test('switching agents removes recurring authorization', () => {
  const original = {
    ...draftAutomation('codex', available, templates[1]),
    enabled: true,
    calendarDetails: true,
  }
  assert.equal(changeAgent(original, 'codex'), original)
  for (const agent of ['claude', 'gemini', 'opencode']) {
    const next = changeAgent(original, agent)
    assert.equal(next.enabled, false)
    assert.equal(next.calendarDetails, false)
    assert.deepEqual(next.sources, [])
    assert.ok(problem(next, available))
  }
})
test('meeting automations require the selected Calendar connection and reject stale scopes', () => {
  const draft = draftAutomation('codex', available, templates[1])
  assert.match(problem({ ...draft, sources: [available[0]] }, available), /Calendar/)
  assert.match(
    problem(
      draft,
      available.map((s) => ({ ...s, binding: 'b' })),
    ),
    /changed/,
  )
  assert.match(problem({ ...draft, instructions: '   ' }, available), /instructions/)
})

const listing = { rules: [], active: null, available }
const workflow = {
  id: 'morning',
  config: { ...draftAutomation('codex', available, templates[2]), enabled: true },
}
test('preview routes never imply a running schedule or use disconnected sources for the overview', () => {
  assert.deepEqual(overviewRoutes(undefined, ['github']), [])
  assert.deepEqual(overviewRoutes(listing, ['slack']), [])
  assert.deepEqual(
    overviewRoutes(listing, ['github', 'slack']).map((r) => [r.inputs, r.signal]),
    Array.from({ length: 3 }, () => [['github'], 'preview']),
  )
  const preview = automationRoutes(listing)
  assert.equal(preview.length, 5)
  assert.ok(preview.every((p) => p.template && !p.rule && p.signal === 'preview'))
  assert.deepEqual(
    preview[0].inputs,
    available.map((a) => a.id),
  )
})
test('saved automation routes distinguish active schedules, real work, paused and changed connections', () => {
  const state = { ...listing, rules: [workflow] }
  const [route] = automationRoutes(state)
  assert.deepEqual(route.inputs, ['github', 'linear'])
  assert.equal(route.signal, 'active')
  assert.equal(route.output, 'Review')
  assert.equal(overviewRoutes(state, ['gmail']).length, 0)
  assert.equal(automationRoutes({ ...state, active: workflow.id })[0].signal, 'running')
  assert.equal(automationRoutes({ ...state, available: [] })[0].signal, 'error')
  assert.equal(
    automationRoutes({ ...state, rules: [{ ...workflow, last: { error: 'Failed' } }] })[0].signal,
    'error',
  )
  const paused = { ...workflow, config: { ...workflow.config, briefing: true, enabled: false } }
  const [briefing] = automationRoutes({ ...state, rules: [paused] })
  assert.equal(briefing.signal, 'paused')
  assert.equal(briefing.output, 'Briefing')
})
test('the main diagram keeps every saved workflow and only its visible inputs', () => {
  const state = { ...listing, rules: Array.from({ length: 16 }, (_, i) => ({ ...workflow, id: String(i) })) }
  const ports = overviewRoutes(state, ['github'])
  assert.equal(ports.length, 16)
  assert.ok(ports.every((r) => r.inputs.length === 1 && r.inputs[0] === 'github'))
  assert.equal(new Set(ports.map((r) => r.id)).size, 16)
})
test('routes preserve assigned agents, sources and outputs even when an agent is shared', () => {
  const second = { ...workflow.config, sources: [available[1]], briefing: true }
  const routes = overviewRoutes(
    {
      ...listing,
      rules: [
        workflow,
        { id: 'daily', config: second },
        { id: 'mail', config: { ...second, agent: 'claude', sources: [available[2]] } },
      ],
    },
    ['github', 'googlecalendar', 'gmail'],
  )
  assert.deepEqual(
    routes.map((r) => [r.inputs, r.rule.config.agent, r.output]),
    [
      [['github'], 'codex', 'Review'],
      [['googlecalendar'], 'codex', 'Briefing'],
      [['gmail'], 'claude', 'Briefing'],
    ],
  )
})

const inputs = [
  { id: 'calendar', targets: ['daily', 'Calendar'] },
  { id: 'github', targets: ['triage', 'daily', 'Delivery'] },
  { id: 'slack', targets: ['followup'] },
]
const steps = [
  { id: 'daily', via: { id: 'a', group: 'codex' }, targets: ['Briefing'] },
  { id: 'triage', via: { id: 'b', group: 'codex' }, targets: ['Review'] },
  { id: 'followup', via: { id: 'c', group: 'claude' }, targets: ['Review'] },
]
test('tracing a shared agent highlights its workflows without crossing sources on app focus', () => {
  const trace = (id) => [...highlightedSteps(inputs, steps, id)]
  assert.deepEqual(trace('calendar'), ['daily'])
  assert.deepEqual(trace('github'), ['daily', 'triage'])
  assert.deepEqual(trace('a'), ['daily', 'triage'])
  assert.deepEqual(trace('triage'), ['triage'])
  assert.deepEqual(trace('Review'), ['triage', 'followup'])
  assert.deepEqual(trace('Delivery'), [])
  assert.deepEqual(trace(undefined), [])
})
test('compact and wide diagrams separate agent, automation, output and direct routes', () => {
  const targets = ['Review', 'Briefing', 'Calendar', 'Delivery'].map((id) => ({ id }))
  for (const compact of [false, true]) {
    const { position, path, height } = connectionLayout(inputs, steps, targets, compact)
    const source = position('left', 0)
    const agent = position('via', 0)
    const rule = position('center', 0)
    const output = position('right', 0)
    const direct = position('right', 2)
    assert.ok(source.x < agent.x - agent.size / 2)
    assert.ok(agent.x + agent.size / 2 < rule.x - rule.size / 2)
    assert.ok(rule.x + rule.size / 2 < output.x && output.x < width)
    assert.equal(agent.y, rule.y)
    assert.ok(((direct.y - position('center', 2).y) * height) / viewHeight > 37)
    assert.doesNotMatch(path(source, direct, false, false), /NaN|Infinity/)
    assert.ok(direct.y < viewHeight)
  }
})

test('a conditional agent and fallback reset prior consent and preserve the other path', () => {
  const a = { name: 'First', agent: 'claude', instructions: 'A' }
  const b = { name: 'Second', agent: 'codex', instructions: 'B' }
  const config = {
    ...draftAutomation('codex', available, templates[1]),
    enabled: true,
    calendarDetails: true,
    requireApproval: true,
  }
  assert.deepEqual(changeBranch(config, 'otherwise', b), {})
  const branch = changeBranch(config, 'match', a).branch
  const changed = changeBranch({ ...config, branch }, 'otherwise', b)
  assert.deepEqual(changed, {
    branch: { profile: a, otherwise: b, when: 'findings' },
    sources: [],
    calendarDetails: false,
    enabled: false,
  })
  const both = { ...config, ...changed }
  assert.equal(changeBranch(both, 'otherwise').branch.otherwise, undefined)
  assert.equal(changeBranch(both, 'match').branch, undefined)
  assert.equal(changeBranch(both, 'match', b).branch.otherwise, b)
  assert.equal(both.requireApproval, true)
  assert.equal(config.enabled, true)
})

test('workflow coordinates remain inside the shared view with room for each node', () => {
  assert.deepEqual(moveNode([333, 110], 0, 10), [333, 120])
  const low = moveNode([10, 20], -100, -100)
  const high = moveNode([666, 233], 50, 50)
  assert.deepEqual(low, [0, 0])
  assert.deepEqual(high, [670, 240])
  const left = placedNode(low)
  const right = placedNode(high)
  assert.equal(left.x, left.size / 2)
  assert.ok(Math.abs(right.x + right.size / 2 - width) < 0.001)
  assert.ok(Math.abs(left.y + right.y - viewHeight) < 0.001)
})

test('a drag is one edit and a new change clears redo', () => {
  const config = draftAutomation('codex', available, templates[0])
  const drag = Symbol()
  let h = startHistory(config)
  for (let y = 0; y <= 200; y++) h = revise(h, { layout: { agent: [320, y] } }, drag)
  assert.equal(h.past.length, 1)
  const moved = h.present
  h = revise(h, 'undo')
  assert.equal(h.present, config)
  assert.equal(revise(h, 'undo'), h)
  assert.equal(revise(h, 'redo').present, moved)
  assert.equal(revise(h, { name: config.name }), h)
  h = revise(h, { name: 'Replacement' })
  assert.equal(revise(h, 'redo'), h)
  assert.equal(h.future.length, 0)
})

test('undo and redo change agent scope, calendar access and approval state together', () => {
  const profile = { name: 'Agent', agent: 'claude', instructions: 'Review changes' }
  const config = {
    ...draftAutomation('codex', available, templates[0]),
    enabled: true,
    requireApproval: true,
    calendarDetails: true,
    branch: { when: 'risk', profile, mapping: ['title'] },
  }
  const changed = revise(startHistory(config), changeBranch(config, 'otherwise', profile))
  assert.deepEqual(changed.present.sources, [])
  assert.equal(changed.present.enabled, false)
  assert.equal(changed.present.calendarDetails, false)
  const restored = revise(changed, 'undo')
  assert.deepEqual(restored.present, config)
  assert.deepEqual(revise(restored, 'redo').present, changed.present)
})

test('history is bounded and merges changes to both Calendar fields', () => {
  const original = { ...draftAutomation('codex', available, templates[0]), calendarDetails: true }
  const action = Symbol()
  let h = revise(startHistory(original), { sources: [] }, action)
  h = revise(h, { calendarDetails: false }, action)
  assert.deepEqual(h.present.sources, [])
  assert.equal(revise(h, 'undo').present, original)
  for (let i = 0; i < 60; i++) h = revise(h, { name: String(i) })
  assert.equal(h.past.length, 50)
  for (let i = 0; i < 55; i++) h = revise(h, 'undo')
  assert.equal(h.present.name, '9')
  assert.equal(h.future.length, 50)
})

test('restoring replaces optional workflow fields in a single undoable, paused draft', () => {
  const saved = { ...draftAutomation('codex', available, templates[0]), enabled: true }
  const draft = {
    ...saved,
    name: 'Changed',
    layout: { agent: [22, 11] },
    requireApproval: true,
    branch: { when: 'risk', profile: { name: 'Triage', agent: 'codex', instructions: 'Check' } },
  }
  const next = restoreWorkflow(saved, draft, available)
  const history = revise(startHistory(draft), next)
  assert.equal(history.present.enabled, false)
  assert.equal(history.present.requireApproval, undefined)
  assert.equal(history.present.branch, undefined)
  assert.equal(history.present.layout, undefined)
  assert.deepEqual(history.present.sources, [])
  assert.deepEqual(revise(history, 'undo').present, draft)
  assert.deepEqual(revise(revise(history, 'undo'), 'redo').present, next)
  assert.equal(saved.enabled, true)
})

test('past grants never reinstate changed sources, agents, instructions or calendar detail access', () => {
  const saved = { ...draftAutomation('codex', available, templates[0]), calendarDetails: true }
  const draft = { ...saved, calendarDetails: false, sources: available.slice(0, 3) }
  const edited = restoreWorkflow(saved, draft, available.slice(1))
  assert.deepEqual(edited.sources, available.slice(1, 3))
  assert.equal(edited.calendarDetails, false)
  assert.equal(restoreWorkflow(saved, saved, available).calendarDetails, true)
  for (const change of [{ agent: 'claude' }, { instructions: 'Changed' }]) {
    assert.deepEqual(restoreWorkflow(saved, { ...draft, ...change }, available).sources, [])
  }
  const profile = { name: 'Review', agent: 'codex', instructions: 'Check' }
  const branch = { profile, when: 'risk', otherwise: profile }
  const prior = { ...saved, branch }
  const current = { ...prior, branch: { ...branch, otherwise: { ...profile, name: 'New profile' } } }
  assert.deepEqual(restoreWorkflow(prior, current, available).sources, [])
})

test('version comparison explains changed bindings without rendering them and includes alternate branches', () => {
  const config = draftAutomation('codex', available, templates[0])
  const changed = { ...config, sources: [{ ...available[0], binding: 'hidden-id' }, ...available.slice(1)] }
  const rows = versionRows(config, changed).filter((r) => r.changed)
  assert.equal(rows.length, 1)
  assert.match(rows[0].right, /Different connection/)
  assert.doesNotMatch(JSON.stringify(rows), /hidden-id/)
  assert.deepEqual(restoreWorkflow(config, changed, available).sources, available.slice(1))
  const profile = { name: 'Review', agent: 'codex', instructions: 'Check' }
  const branch = { profile, when: 'risk', otherwise: profile, mapping: ['kind', 'detail'] }
  const labels = versionRows(config, { ...config, branch, layout: { output: [5, 6] } })
    .filter((r) => r.changed)
    .map((r) => r.label)
  assert.deepEqual(labels, [
    'Condition',
    'Conditional agent',
    'Conditional instructions',
    'Shared fields',
    'Otherwise',
    'Otherwise instructions',
    'Step positions',
  ])
})

test('example workflows have independent bounded history with unchanged saves ignored and deletion cleanup', () => {
  const start = sampleWorkflowVersions('demo').versions
  assert.equal(start[0].at, null)
  const config = start[0].config
  const item = sampleAutomations('', { method: 'POST', body: JSON.stringify(config) }).data.rules.at(-1)
  const id = item.id
  function save(value) {
    sampleAutomations('/' + id, { method: 'PUT', body: JSON.stringify(value) })
  }
  save(config)
  assert.equal(sampleWorkflowVersions(id).versions.length, 1)
  for (let i = 0; i < 24; i++) save({ ...config, name: 'Edit ' + i })
  const { versions } = sampleWorkflowVersions(id)
  assert.equal(versions.length, 20)
  assert.equal(versions[0].number, 25)
  assert.equal(versions.at(-1).number, 6)
  assert.deepEqual(sampleWorkflowVersions('demo').versions, start)
  sampleAutomations('/' + id, { method: 'DELETE' })
  assert.throws(() => sampleWorkflowVersions(id), /not found/)
})
