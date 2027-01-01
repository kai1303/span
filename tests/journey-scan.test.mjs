import test from 'node:test'
import assert from 'node:assert/strict'
import { scanJourneys } from '../src/domains/people/journeyScan.ts'
import { initialPlan, stages } from '../src/domains/people/onboarding/model.ts'
import { newDeparture, checks } from '../src/domains/people/offboarding/model.ts'
import { journeyCommand, scanPrompt } from '../src/shell/journeyCommand.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { composeMessage, followUps } from '../src/design-system/corner/agent.ts'
import { agentSuggestions } from '../src/shell/agentSuggestions.ts'
import { peopleSummary } from '../src/shell/peopleSummary.ts'
import { newCandidate, move } from '../src/domains/hiring/model.ts'
import { readRoute } from '../src/shell/navigation.ts'

const today = '2026-12-28'
const person = (id, props = {}) => ({ id, kind: 'person', title: id, ...props })
const plan = (start, stage = 0) => {
  const p = { ...initialPlan(), start, stage }
  for (const list of p.lists.slice(0, stage)) for (const t of list) t.done = true
  return p
}
const departure = (lastDay, data = {}) => ({ ...newDeparture(), lastDay, ...data })
const scan = (people, scope = 'both') => scanJourneys(people, today, scope).journeys

test('scan uses local days, orders oldest first and does not change plans or disclose private fields', () => {
  const p = plan('2026-12-30')
  p.lists[0][0].owner = 'Maya'
  const items = [
    person('Maya'),
    person('Alex', { onboarding: p, body: 'private' }),
    person('Jordan', { onboarding: plan('2027-01-02') }),
    person('Sam', { onboarding: plan('2027-01-20') }),
    person('Avery', { offboarding: departure('2026-12-22') }),
  ]
  const before = structuredClone(items)
  const rows = scan(items)
  assert.deepEqual(
    rows.map((r) => [r.name, r.status]),
    [
      ['Avery', 'Overdue'],
      ['Alex', 'Overdue'],
      ['Jordan', 'Due today'],
      ['Sam', 'On track'],
    ],
  )
  assert.equal(rows[1].findings[0].date, '2026-12-25')
  assert.equal(rows[1].findings[0].owner, 'Maya')
  assert.equal(rows[1].findings[1].date, today)
  assert.equal(scan(items, 'offboarding').length, 1)
  assert.equal(scan(items, 'onboarding').length, 3)
  assert.doesNotMatch(JSON.stringify(rows), /private/)
  assert.deepEqual(items, before)
})

test('closed plans, paused onboarding, templates and unrelated people are excluded, hires without plans need start dates', () => {
  const both = person('paused', { onboarding: initialPlan(), offboarding: departure('2027-01-02') })
  const rows = scanJourneys(
    [
      person('closed', { offboarding: departure(today, { completed: today }) }),
      person('complete', { onboarding: plan(today, stages.length) }),
      person('employee'),
      person('new'),
      person('template', { kind: 'position', onboarding: initialPlan() }),
      both,
    ],
    today,
    'both',
    new Set(['new']),
  ).journeys
  assert.deepEqual(
    rows.map((r) => [r.name, r.kind, r.status]),
    [
      ['new', 'onboarding', 'Blocked'],
      ['paused', 'offboarding', 'On track'],
    ],
  )
  assert.match(rows[0].findings[0].task, /start date/)
  assert.deepEqual(scan([]), [])
})

test('access gates explain missing prerequisites and verification without sharing accounts or notes', () => {
  const p = plan('2027-01-10', 1)
  const [email, slack, github, tracker] = p.lists[1]
  email.done = true
  slack.access.status = 'Requested'
  github.access.status = 'Granted'
  tracker.access.note = 'secret'
  tracker.access.binding = { provider: 'GitHub', account: 'private-login', target: 'private-team' }
  const [row] = scan([person('Alex', { onboarding: p })])
  assert.equal(row.status, 'Blocked')
  assert.equal(row.findings.length, 3)
  assert.match(row.findings[0].reason, /request/)
  assert.match(row.findings[1].reason, /test access/)
  assert.match(row.findings[2].reason, /owner and access level/)
  assert.doesNotMatch(JSON.stringify(row), /secret|private-|Work email/)
})

test('offboarding requires evidence, counts inventory separately and waits for the last day to confirm', () => {
  const p = departure('2026-12-30', {
    work: true,
    knowledge: true,
    removals: [{ system: 'Slack', outcome: 'No access', note: 'secret', date: today }],
  })
  const row = person('Alex', { offboarding: p, systemAccess: initialPlan().lists[1].slice(0, 2) })
  const [result] = scan([row])
  assert.equal(result.status, 'Blocked')
  assert.deepEqual(
    result.findings.map((f) => f.task),
    [checks.inventory, 'Work email'],
  )
  assert.doesNotMatch(JSON.stringify(result), /secret|Slack/)
  p.inventory = p.equipment = p.exit = true
  p.removals.push({ system: 'Work email', outcome: 'Removed', date: today, note: 'verified' })
  assert.equal(scan([row])[0].status, 'On track')
  p.lastDay = today
  assert.equal(scan([row])[0].status, 'Due today')
  p.lastDay = '2026-12-27'
  assert.equal(scan([row])[0].findings[0].task, 'Confirm departure')
  assert.equal(scan([row])[0].status, 'Overdue')
})

test('local scan commands support both boards, stay out of tools and cannot fall through to an external request', () => {
  const question = "Scan the status of both Onboarding and Offboarding and tell me what's overdue or blocked"
  assert.equal(journeyCommand(question), 'both')
  assert.equal(journeyCommand('Offboarding status'), 'offboarding')
  assert.equal(journeyCommand("What's overdue or blocked?", 'onboarding'), 'onboarding')
  assert.equal(journeyCommand('Write an onboarding guide'), undefined)
  for (const key of ['onboarding', 'offboarding']) {
    const { page } = readRoute('#/' + key)
    assert.equal(agentSuggestions({ page, role: 'em' })[0].prompt, scanPrompt)
    assert.throws(() => requestBody({ page }, { question, attached: false }), /locally/)
    assert.throws(
      () => requestBody({ page }, { question: scanPrompt, attached: true, toolFiles: [{}] }),
      /locally/,
    )
  }
  const context = { href: '#/onboarding', id: 'People' }
  const msg = composeMessage(
    { text: question, context: true },
    context,
    () => ({ summary: 'Local', content: 'report' }),
    'workspace',
  )
  assert.equal(msg.spanMcp, false)
  assert.equal(msg.tools, false)
  assert.deepEqual(followUps([msg], context), [])
})

test('People counts active records once and surfaces only follow-ups and plans needing attention', () => {
  const due = newCandidate(today)
  due.candidate.followUp = today
  due.title = 'Private applicant'
  const items = [
    person('automatic'),
    person('future', { onboarding: plan('2027-02-01') }),
    person('confirmed', { onboarding: plan(today, stages.length) }),
    person('leaving', { onboarding: plan(today), offboarding: departure(today) }),
    person('former', { offboarding: departure(today, { completed: today }) }),
  ]
  const records = [
    ...items,
    due,
    newCandidate(today),
    move(newCandidate(today), 'Rejected', today, 'Missing qualifications'),
  ]
  assert.deepEqual(peopleSummary(records, items, today, new Set(['automatic'])), {
    counts: { hiring: 2, onboarding: 2, offboarding: 1 },
    attention: { hiring: 1, onboarding: 1, offboarding: 1 },
  })
})
