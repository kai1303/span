import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, filterIntegrations } from '../src/domains/workspace/integrationCatalog.ts'
import { integrationIcons } from '../src/domains/workspace/integrationIcons.ts'

test('each integration has a unique map node, a logo and distinct destinations', () => {
  assert.equal(new Set(catalog.map((app) => app.id)).size, catalog.length)
  for (const app of catalog) {
    assert.ok(integrationIcons[app.id])
    assert.ok(app.targets.length)
    assert.equal(new Set(app.targets).size, app.targets.length)
  }
})

test('connected, available and planned views reflect registered services and connection changes', () => {
  const services = { googlecalendar: { connected: true }, github: { connected: false } }
  const ids = (mine, filter, category = 'All apps') =>
    filterIntegrations(services, mine, category, filter).map((row) => row.id)
  assert.deepEqual(ids(true, 'Any status'), ['googlecalendar'])
  assert.deepEqual(ids(false, 'Connected'), ['googlecalendar'])
  assert.deepEqual(ids(false, 'Not connected'), ['github'])
  assert.deepEqual(ids(false, 'Available'), ['googlecalendar', 'github'])
  assert.deepEqual(ids(false, 'Available', 'Engineering'), ['github'])
  assert.deepEqual(ids(false, 'Planned', 'Engineering'), ['gitlab'])
  assert.equal(ids(false, 'Planned').length, catalog.length - 2)
  services.github.connected = true
  assert.deepEqual(ids(true, 'Any status'), ['googlecalendar', 'github'])
  services.googlecalendar.connected = false
  assert.deepEqual(ids(true, 'Any status', 'Planning'), [])
})
