import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../src/domains/workspace/integrationCatalog.ts'
import { integrationIcons } from '../src/domains/workspace/integrationIcons.ts'
import {
  connectionState,
  destinations,
  optionsFor,
  setupInfo,
  setupValid,
} from '../src/domains/workspace/appConnections.ts'

test('all apps bundle independent SVG logos and every remote app has a setup contract', () => {
  assert.equal(Object.keys(setupInfo).length, catalog.length - 2)
  for (const app of catalog) {
    const svg = decodeURIComponent(integrationIcons[app.id])
    assert.match(svg, /^data:image\/svg\+xml,<svg/)
    assert.doesNotMatch(svg, /undefined|<script/)
    if (['googlecalendar', 'github'].includes(app.id)) continue
    assert.ok(setupInfo[app.id])
    const options = optionsFor(app)
    assert.equal(options.fields.length, 3)
    assert.ok(options.targets.every((t) => destinations[t]))
    const auth = app.id.startsWith('google') || app.id === 'gmail'
    assert.equal(setupValid(app.id, { token: '', options }, null), auth)
    assert.equal(
      setupValid(app.id, { token: 'ok', options: { ...options, fields: [false, false, false] } }, null),
      false,
    )
    assert.equal(setupValid(app.id, { token: 'ok', options: { ...options, targets: [] } }, null), false)
  }
})
test('[documents] Notion Page text is separate from legacy metadata and rejects other providers', () => {
  const options = optionsFor(catalog.find((app) => app.id === 'notion'))
  assert.deepEqual(options.fields, [true, true, true])
  assert.equal(options.notionPageText, false)
  const { notionPageText, ...legacy } = options
  const valid = (id, options) => setupValid(id, { token: 'demo', options }, null)
  assert.ok(valid('notion', legacy))
  assert.ok(valid('notion', { ...legacy, notionPageText: true, fields: [false, false, false] }))
  assert.equal(valid('notion', { ...legacy, notionPageText: 'true' }), false)
  assert.equal(valid('notion', { ...options, project: '12' }), false)
  assert.equal(valid('notion', { ...options, fields: [true, true, true, true] }), false)
  const cloud = {
    ...optionsFor(catalog.find((app) => app.id === 'confluence')),
    site: 'https://demo.atlassian.net',
    email: 'demo@example.org',
    project: '42',
  }
  assert.deepEqual(cloud.fields, [true, true, false])
  assert.ok(valid('confluence', cloud))
  for (const notionPageText of [true, false]) {
    assert.equal(valid('confluence', { ...cloud, notionPageText }), false)
    assert.equal(valid('linear', { ...legacy, notionPageText }), false)
  }
})

test('[connectors] Sentry and Datadog require bounded credentials and Insights-only setup', () => {
  const sentry = optionsFor(catalog.find((a) => a.id === 'sentry'))
  assert.ok(
    setupValid('sentry', { options: { ...sentry, project: 'acme-prod' }, token: 'bearer-token' }, null),
  )
  assert.equal(
    setupValid('sentry', { options: { ...sentry, project: 'evil/example' }, token: 'token' }, null),
    false,
  )
  const datadog = optionsFor(catalog.find((a) => a.id === 'datadog'))
  assert.ok(
    setupValid('datadog', { options: datadog, token: '', apiKey: 'api', applicationKey: 'app' }, null),
  )
  assert.equal(
    setupValid('datadog', { options: datadog, token: '', apiKey: 'api', applicationKey: '' }, null),
    false,
  )
  assert.ok(setupValid('datadog', { options: datadog, token: '' }, datadog))
})
test('Jira requires project details and never reuses the same token for a different site', () => {
  const options = {
    ...optionsFor(catalog.find((a) => a.id === 'jira')),
    project: 'ENG',
    email: 'test@example.org',
    site: 'https://demo.atlassian.net',
  }
  assert.ok(setupValid('jira', { options, token: 'demo' }, null))
  assert.ok(setupValid('jira', { options, token: '' }, options))
  for (const site of ['https://evil.test', 'https://demo.atlassian.net/path', 'http://demo.atlassian.net']) {
    assert.equal(setupValid('jira', { options: { ...options, site }, token: 'demo' }, null), false)
  }
  assert.equal(
    setupValid('jira', { options: { ...options, site: 'https://other.atlassian.net' }, token: '' }, options),
    false,
  )
})
test('connection labels reflect server state only', () => {
  const base = { configured: true, connected: false }
  assert.equal(connectionState(base, false), 'Not connected')
  assert.equal(connectionState({ ...base, busy: true }, false), 'Connecting…')
  assert.equal(connectionState({ ...base, connected: true }, true), 'Unavailable')
  assert.equal(connectionState({ ...base, connected: true, paused: true }, false), 'Paused')
  assert.equal(connectionState({ ...base, connected: true, error: 'Denied' }, false), 'Needs attention')
})
test('Gmail imports one label via Google OAuth and protects the connected sender', () => {
  const options = optionsFor(catalog.find((a) => a.id === 'gmail'))
  assert.equal(options.label, 'Inbox')
  const valid = (patch, token = '') => setupValid('gmail', { options: { ...options, ...patch }, token }, null)
  assert.ok(valid({ label: 'Team/Follow up' }))
  for (const label of ['', '  ', 'Spam', 'trash', 'DRAFT', 'a\nb', 'á'.repeat(120)])
    assert.equal(valid({ label }), false)
  assert.equal(valid({ email: 'other@example.org' }), false)
  assert.equal(valid({}, 'secret'), false)
})
test('GitLab and Confluence require explicit project or space scope', () => {
  for (const id of ['gitlab', 'confluence']) {
    const options = { ...optionsFor(catalog.find((a) => a.id === id)), project: '42' }
    if (id === 'confluence') {
      assert.equal(options.fields[2], false)
      options.site = 'https://demo.atlassian.net'
      options.email = 'demo@example.org'
    }
    assert.ok(setupValid(id, { options, token: 'ok' }, null))
    for (const project of ['0', '001', '-2', 'team/example', '1?other', '9223372036854775808']) {
      assert.equal(setupValid(id, { options: { ...options, project }, token: 'ok' }, null), false)
    }
    if (id === 'gitlab')
      assert.equal(
        setupValid(id, { options: { ...options, fields: [false, false, true] }, token: 'ok' }, null),
        false,
      )
    else
      assert.equal(
        setupValid(id, { options: { ...options, site: 'https://other.atlassian.net' }, token: '' }, options),
        false,
      )
  }
})

test('personal Slack can read just a thread without granting access to a channel feed or task imports', async () => {
  const { slackSelection, historyError } = await import('../src/domains/workspace/slackHistory.ts')
  const root = 'https://example.slack.com/archives/C12345/p1700000000000001'
  const reply =
    'https://example.slack.com/archives/C12345/p1700000020000001?thread_ts=1700000000.000001&cid=C12345'
  const slackHistory = slackSelection('', reply + ', ' + root)
  assert.deepEqual(slackHistory, { channels: [], threads: [root] })
  const options = {
    ...optionsFor(catalog.find((a) => a.id === 'slack')),
    fields: [false, false, false],
    targets: [],
    slackHistory,
  }
  assert.equal(setupValid('slack', { options, token: 'sample' }, null), true)
  assert.equal(setupValid('linear', { options, token: 'sample' }, null), false)
  assert.deepEqual(slackSelection('G123 C123, c123', '').channels, ['C123', 'G123'])
  for (const input of [
    slackSelection('', ''),
    slackSelection('D123', ''),
    slackSelection('C1 C2 C3 C4 C5 C6', ''),
    slackSelection('', root.replace('slack.com', 'slack.com.example.net')),
    slackSelection('', reply.replace('1700000000.000001', 'bad')),
  ])
    assert.ok(historyError(input))
})

test('task apps accept only their own scope, credentials and destinations', () => {
  for (const id of ['asana', 'clickup', 'todoist']) {
    const app = catalog.find((item) => item.id === id)
    assert.equal(app.category, 'Planning')
    const options = { ...optionsFor(app), project: '42' }
    const valid = (patch, token = 'fixture', current = null) =>
      setupValid(id, { options: { ...options, ...patch }, token }, current)
    assert.ok(valid({}))
    assert.ok(valid({}, '', options))
    assert.equal(valid({}, ''), false)
    assert.equal(valid({}, 'bad token'), false)
    assert.equal(valid({}, 'x'.repeat(4097)), false)
    for (const project of ['12/34', 'a?b', 'bad id', 'a'.repeat(65)]) assert.equal(valid({ project }), false)
    for (const project of ['', '6XGgm6PHrGgMpCFX']) assert.equal(valid({ project }), id === 'todoist')
    assert.equal(valid({ site: 'https://example.org' }), false)
    assert.equal(valid({ targets: ['Projects'] }), id !== 'todoist')
    assert.equal(valid({ targets: ['My tasks', 'My tasks'] }), false)
    assert.equal(valid({ targets: ['Team'] }), false)
    if (id !== 'todoist') {
      for (const project of ['0', '001', '9223372036854775808']) assert.equal(valid({ project }), false)
    }
  }
})
