import test from 'node:test'
import assert from 'node:assert/strict'
import { publishable, requestFor, destinations, notionPage } from '../src/domains/workspace/publishing.ts'

const info = {
  version: 7,
  preview: { title: 'Release', description: null, start: null, end: null },
  body: 'Optional',
  choices: { repos: ['demo/tools'], linear: true, calendar: null },
  jobs: [],
}
test('private record types and meeting notes stay outside publishing', () => {
  for (const kind of ['growth', 'project', 'person', 'report', 'risk', 'budget', 'service'])
    assert.equal(publishable({ kind }), false)
  assert.equal(publishable({ kind: 'issue', labels: ['Milestone'] }), false)
  assert.ok(publishable({ kind: 'meeting' }))
  assert.equal(publishable({ kind: 'document', category: 'Meeting notes' }), false)
  for (const kind of ['document', 'deployment', 'incident']) assert.ok(publishable({ kind }))
  assert.ok(publishable({ kind: 'issue' }))
})
test('only active destinations and explicitly included fields are sent', () => {
  assert.deepEqual(destinations(info.choices), ['github', 'linear'])
  for (const [provider, target] of [
    ['github', ''],
    ['github', 'unselected/repo'],
    ['linear', 'ENG-5'],
    ['googlecalendar', 'me'],
  ]) {
    assert.equal(requestFor(info, provider, target, false, false), undefined)
  }
  const payload = requestFor(info, 'github', 'demo/tools', false, false)
  assert.deepEqual(payload.preview, info.preview)
  assert.equal(JSON.stringify(payload).includes('Optional'), false)
  assert.equal(requestFor(info, 'linear', 'ENG', true, false).preview.description, 'Optional')
  const meeting = { ...info, body: null, choices: { repos: [], calendar: 'me', linear: false } }
  assert.deepEqual(destinations(meeting.choices), ['googlecalendar'])
  assert.equal(requestFor(meeting, 'googlecalendar', 'me', false, false).preview.description, null)
})
test('block pending and ambiguous sends and require explicit approval after conflicts', () => {
  const attempt = (phase, overwrite, approve) =>
    requestFor(
      { ...info, jobs: [{ provider: 'linear', target: 'ENG', phase, overwrite }] },
      'linear',
      'ENG',
      false,
      approve,
    )
  for (const phase of ['queued', 'authorizing', 'sending', 'uncertain'])
    assert.equal(attempt(phase, false, false), undefined)
  assert.equal(attempt('conflict', true, false), undefined)
  assert.equal(attempt('failed', true, false), undefined)
  assert.ok(attempt('conflict', true, true))
  assert.ok(attempt('failed', false, false))
})

test('suppress an unchanged publication while allowing an explicit description update', () => {
  const data = {
    ...info,
    jobs: [{ provider: 'github', target: 'demo/tools', phase: 'sent', unchanged: true, description: false }],
  }
  assert.equal(requestFor(data, 'github', 'demo/tools', false, false), undefined)
  assert.equal(requestFor(data, 'github', 'demo/tools', true, false).preview.description, 'Optional')
})

test('Slack accepts channel IDs, excludes direct messages and caps plain text', () => {
  const data = { ...info, choices: { ...info.choices, slack: true } }
  assert.deepEqual(destinations(data.choices), ['github', 'linear', 'slack'])
  for (const channel of ['D12345678', 'U12345678', 'general', 'C1', 'C12345678/extra']) {
    assert.equal(requestFor(data, 'slack', channel, false, false), undefined)
  }
  assert.equal(requestFor(data, 'slack', 'C12345678', false, false).preview.description, null)
  assert.equal(requestFor(data, 'slack', 'G12345678', true, false).preview.description, 'Optional')
  const long = { ...data, body: 'a'.repeat(3000) }
  assert.equal(requestFor(long, 'slack', 'C12345678', true, false), undefined)
  assert.ok(requestFor(long, 'slack', 'C12345678', false, false))
})
test('Jira publishes only to the configured project and enforces the summary limit', () => {
  const jira = 'https://demo.atlassian.net/ENG'
  const data = { ...info, choices: { ...info.choices, jira } }
  assert.ok(requestFor(data, 'jira', jira, false, false))
  assert.equal(requestFor(data, 'jira', 'https://demo.atlassian.net/OTHER', false, false), undefined)
  assert.equal(
    requestFor({ ...data, preview: { ...info.preview, title: 'a'.repeat(256) } }, 'jira', jira, false, false),
    undefined,
  )
})
test('Meet uses separate authorization and reuses the link after rescheduling', () => {
  const meeting = {
    ...info,
    choices: { calendar: 'user@example.org', googlemeet: true, repos: [] },
    body: null,
  }
  assert.deepEqual(destinations(meeting.choices), ['googlecalendar', 'googlemeet'])
  assert.ok(requestFor(meeting, 'googlemeet', 'Google Meet', false, false))
  assert.equal(requestFor(info, 'googlemeet', 'Google Meet', false, false), undefined)
  assert.equal(
    requestFor(
      { ...meeting, jobs: [{ provider: 'googlemeet', target: 'Google Meet', phase: 'sent' }] },
      'googlemeet',
      'Google Meet',
      false,
      false,
    ),
    undefined,
  )
})

test('document exports only send selected text under the chosen parent', () => {
  const data = { ...info, kind: 'document', choices: { repos: [], googledrive: true, notion: true } }
  const parent = '11111111-2222-4333-8444-555555555555'
  assert.deepEqual(destinations(data.choices), ['googledrive', 'notion'])
  assert.equal(
    notionPage('https://www.notion.so/team/Release-' + parent.replaceAll('-', '') + '?source=copy_link'),
    parent,
  )
  assert.equal(notionPage('https://other.test/' + parent), '')
  assert.equal(notionPage('00000000000000000000000000000000'), '')
  assert.equal(requestFor(data, 'notion', 'invalid', false, false), undefined)
  assert.equal(requestFor(data, 'googledrive', 'Shared', false, false), undefined)
  assert.equal(requestFor(data, 'googledrive', 'My Drive', false, false).preview.description, null)
  assert.equal(requestFor(data, 'notion', parent, true, false).preview.description, 'Optional')
  assert.equal(requestFor(data, 'slack', 'C12345678', false, false), undefined)
})
test('Grafana target must be an exact dashboard on the configured origin', () => {
  const grafana = 'https://demo.grafana.net'
  const data = { ...info, choices: { repos: [], grafana } }
  assert.deepEqual(destinations(data.choices), ['grafana'])
  for (const target of [
    'https://other.grafana.net/d/live',
    grafana + '/d/../foo',
    grafana + '/d/',
    grafana + '/d/foo?admin=1',
  ])
    assert.equal(requestFor(data, 'grafana', target, false, false), undefined)
  assert.ok(requestFor(data, 'grafana', grafana + '/d/release-ops', false, false))
  assert.equal(requestFor(data, 'pagerduty', 'Q123ABC', false, false), undefined)
})
test('PagerDuty only accepts incident IDs, bounded notes and reviewed conflicts', () => {
  const data = { ...info, choices: { repos: [], pagerduty: true }, body: 'x'.repeat(2100) }
  assert.deepEqual(destinations(data.choices), ['pagerduty'])
  assert.equal(requestFor(data, 'pagerduty', '123456', false, false), undefined)
  assert.equal(requestFor(data, 'pagerduty', 'Q123ABC', true, false), undefined)
  assert.ok(requestFor(data, 'pagerduty', 'Q123ABC', false, false))
  const conflict = {
    ...data,
    jobs: [{ provider: 'pagerduty', target: 'Q123ABC', phase: 'conflict', overwrite: true }],
  }
  assert.equal(requestFor(conflict, 'pagerduty', 'Q123ABC', false, false), undefined)
  assert.ok(requestFor(conflict, 'pagerduty', 'Q123ABC', false, true))
})

test('Gmail separates draft and send, matches the sender and requires nonempty confirmed mail', () => {
  const from = 'owner@example.org'
  const to = 'team+ops@example.org'
  const data = { ...info, kind: 'document', choices: { gmail: from, repos: [] } }
  const draft = 'draft:' + from + ':' + to
  const send = 'send:' + from + ':' + to
  const post = (target, body = false, confirmation = '') =>
    requestFor(data, 'gmail', target, body, false, confirmation)
  assert.deepEqual(destinations(data.choices), ['gmail'])
  assert.equal(post(draft).preview.description, null)
  assert.equal(post(draft, true).confirmSend, undefined)
  assert.equal(post(send), undefined)
  assert.equal(post(send, false, to), undefined)
  assert.equal(post(send, true, 'else@example.org'), undefined)
  assert.equal(post(send, true, to).confirmSend, to)
  assert.equal(post(send, true, to).preview.description, info.body)
  for (const value of [
    'team',
    'a@example.org,b@example.org',
    'a@b.com\r\nCc: leak@example.org',
    'b@-a.com',
    'name@domain',
    'a..b@a.com',
  ])
    assert.equal(post('draft:' + from + ':' + value), undefined)
  assert.equal(post('draft:other@example.org:' + to), undefined)
  assert.equal(requestFor({ ...data, body: null }, 'gmail', send, true, false, to), undefined)
  assert.equal(requestFor({ ...data, kind: 'meeting' }, 'gmail', draft, false, false), undefined)
  assert.equal(
    requestFor(
      { ...data, jobs: [{ provider: 'gmail', phase: 'uncertain', target: send }] },
      'gmail',
      send,
      true,
      false,
      to,
    ),
    undefined,
  )
})
