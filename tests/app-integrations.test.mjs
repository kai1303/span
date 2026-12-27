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

test('all thirteen apps bundle independent SVG logos and every remote app has a setup contract', () => {
  assert.equal(Object.keys(setupInfo).length, 11)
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
