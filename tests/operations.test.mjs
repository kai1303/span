import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { catalog, state } from '../src/domains/operations/catalog.ts'
import { dora, trend, formatMetric } from '../src/domains/operations/dora.ts'
import { validate } from '../src/domains/validate.ts'
import { normalize } from '../server/ingestion/model.ts'

const day = '2026-03-08'
const at = new Date(day + 'T00:00').getTime()
const minute = 60000
const row = (kind, id, fields) => ({ ...draftItem(kind), id, title: id, [kind]: fields })
const service = row('service', 'auth', { tier: 'Critical', teamName: 'Identity' })
const other = row('service', 'log', { tier: 'Standard', teamName: 'Platform', dependencies: ['auth'] })
const event = { serviceId: 'auth', environment: 'Production', at }
const deployment = (id, patch = {}) => row('deployment', id, { ...event, outcome: 'Deployed', ...patch })
const incident = (id, patch = {}) =>
  row('incident', id, { ...event, severity: 'SEV2', causedBy: 'first', ...patch })
const first = deployment('first', { committedAt: at - 10 * minute })
const second = deployment('second', { at: at + 20 * minute, committedAt: at - 10 * minute, fixes: 'outage' })
const outage = incident('outage', { resolvedAt: at + 30 * minute })

test('all five DORA metrics use production cohorts and preserve the evidence', () => {
  const c = catalog([
    service,
    other,
    first,
    second,
    outage,
    incident('later', { resolvedAt: at + 50 * minute }),
    deployment('build', { outcome: 'Pipeline failed' }),
    deployment('stage', { environment: 'Staging' }),
    deployment('old', { at: at - 1 }),
    deployment('after', { at: new Date('2026-03-15T00:00').getTime() }),
    deployment('other', { serviceId: 'log' }),
  ])
  const report = dora(c, day, 7, 'Identity')
  assert.deepEqual(report.values, [2, 20 * minute, 50, 50 * minute, 50])
  assert.deepEqual(report.counts, [2, 2, 1, 1, 1])
  assert.equal(report.evidence.find((e) => e.failed).linked.length, 2)
  assert.equal(dora(c, day, 7, '', 'log').values[0], 1)
  assert.equal(dora(c, day, 7).values[0], 3)
  assert.equal(trend(report.evidence, day, 7, 0).data.length, 7)
  assert.deepEqual(trend(report.evidence, day, 7, 2).data, [{ date: day, value: 50 }])
  assert.equal(trend(report.evidence, day, 7, 3).data[0].value, 50)
})
test('open failures affect the failure rate once and stay out of recovery medians', () => {
  const c = catalog([
    service,
    first,
    outage,
    incident('open'),
    deployment('rollback', { outcome: 'Rolled back', recoveredAt: at + 15 * minute }),
  ])
  assert.equal(state(service, c), 'Incident open')
  assert.deepEqual(dora(c, day, 7).values, [2, 10 * minute, 100, 15 * minute, 0])
  assert.deepEqual(dora(c, day, 7, 'Other').values, Array(5).fill(undefined))
  assert.equal(formatMetric(2, 0), '0%')
  assert.equal(formatMetric(2, undefined), '—')
  assert.equal(state(service, catalog([service, first, outage])), 'No open incidents')
})
test('a standalone incident or missing lead time never manufactures a duration', () => {
  const c = catalog([service, incident('other', { causedBy: undefined }), deployment('manual')])
  assert.deepEqual(dora(c, day, 7).values, [1, undefined, 0, undefined, 0])
})
test('operation forms catch reversed times, malformed links, unknown services and missing team', () => {
  assert.throws(() => validate(deployment('bad', { committedAt: at + 1 }), [service]), /Commit/)
  assert.throws(() => validate(incident('bad', { resolvedAt: at - 1 }), [service, first]), /Resolution/)
  assert.throws(() => validate(incident('bad', { environment: 'Staging' }), [service, first]), /environment/)
  assert.throws(() => validate(incident('bad', { at: at - 1 }), [service, first]), /occur first/)
  assert.throws(() => validate(deployment('bad', { url: 'javascript:alert(1)' }), [service]), /HTTP/)
  assert.throws(() => validate(first, []), /service/)
  assert.throws(() => validate(row('service', 'bad', { teamName: ' ' }), []), /team/)
})
test('ingestion keeps service, cause, remediation and dependency relationships', () => {
  const edges = (r) => normalize({ at }, { type: 'record', id: r.id, data: r }).edges
  assert.deepEqual(edges(other), [['dependsOn', 'auth']])
  assert.deepEqual(edges(outage), [
    ['service', 'auth'],
    ['causedBy', 'first'],
  ])
  assert.deepEqual(edges(second), [
    ['service', 'auth'],
    ['fixes', 'outage'],
  ])
  assert.throws(() => edges(deployment('bad', { committedAt: at + 1 })))
})
