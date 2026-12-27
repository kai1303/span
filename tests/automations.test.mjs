import test from 'node:test'
import {
  connectionLayout,
  highlightedSteps,
  viewHeight,
  width,
} from '../src/design-system/connectionLayout.ts'
import { automationRoutes, overviewRoutes } from '../src/domains/workspace/automationRoutes.ts'
import assert from 'node:assert/strict'
import {
  draftAutomation,
  changeAgent,
  describe,
  templates,
  problem,
} from '../src/domains/workspace/automation.ts'

const available = ['github', 'googlecalendar', 'gmail', 'linear'].map((id) => ({
  id,
  scope: id,
  binding: 'a',
}))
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
