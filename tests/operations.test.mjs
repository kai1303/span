import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { catalog, state } from '../src/domains/operations/catalog.ts'
import { dora, trend, formatMetric } from '../src/domains/operations/dora.ts'
import { validate } from '../src/domains/validate.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { releaseTimeline } from '../src/domains/operations/timeline.ts'
import {
  deploymentPeriod,
  deploymentPreset,
  operationsPath,
  releaseSummary,
} from '../src/domains/operations/deployments.ts'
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
  const c = catalog(
    [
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
    ],
    at + 86400000,
  )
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
  const c = catalog(
    [
      service,
      first,
      outage,
      incident('open'),
      deployment('rollback', { outcome: 'Rolled back', recoveredAt: at + 15 * minute }),
    ],
    at + 86400000,
  )
  assert.equal(state(service, c), 'Incident open')
  assert.deepEqual(dora(c, day, 7).values, [2, 10 * minute, 100, 15 * minute, 0])
  assert.deepEqual(dora(c, day, 7, 'Other').values, Array(5).fill(undefined))
  assert.equal(formatMetric(2, 0), '0%')
  assert.equal(formatMetric(2, undefined), '—')
  assert.equal(state(service, catalog([service, first, outage], at + 86400000)), 'No open incidents')
})
test('a standalone incident or missing lead time never manufactures a duration', () => {
  const c = catalog([service, incident('other', { causedBy: undefined }), deployment('manual')], at)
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

test('future releases, linked incidents and recoveries take effect at their recorded time', () => {
  const future = deployment('scheduled', { at: at + minute })
  const incidentLater = incident('later', { at: at + minute, resolvedAt: at + 2 * minute })
  const records = [service, first, future, incidentLater]
  const now = catalog(records, at)
  assert.equal(state(future, now), 'Upcoming')
  assert.equal(now.latest.get('auth'), first)
  assert.equal(state(first, now), 'Deployed')
  assert.equal(dora(now, day, 7).values[0], 1)
  const later = catalog(records, at + minute)
  assert.equal(later.latest.get('auth'), future)
  assert.equal(state(service, later), 'Incident open')
  assert.equal(dora(later, day, 7).values[3], undefined)
  assert.equal(dora(catalog(records, at + 2 * minute), day, 7).values[3], 2 * minute)
})

test('a failed pipeline cannot cause or remediate an incident via editor or import', () => {
  const failed = deployment('build', { outcome: 'Pipeline failed', fixes: 'outage' })
  assert.throws(() => validate(failed, [service, outage]), /failed pipeline/i)
  assert.throws(
    () => validate(incident('test', { causedBy: 'build' }), [service, failed]),
    /failed pipeline/i,
  )
  assert.throws(() => normalize({ at }, { type: 'record', id: 'build', data: failed }))
})

test('release timeline connects the commit, deployment, incident, repair and restoration in order', () => {
  const rows = [second, outage, first, service]
  const steps = releaseTimeline(first, catalog(rows, at + 30 * minute))
  assert.deepEqual(
    steps.map((s) => s.kind),
    ['commit', 'release', 'incident', 'fix', 'restore'],
  )
  assert.equal(steps[2].record, outage)
  assert.equal(steps[3].record, second)
  assert.equal(steps[4].note, '30m recovery time')
  assert.deepEqual(
    releaseTimeline(first, catalog(rows, at)).map((s) => s.kind),
    ['commit', 'release', 'incident'],
  )
})

test('scoped summaries count failed releases once and exclude failed pipelines and upcoming changes', () => {
  const rows = [
    first,
    second,
    outage,
    incident('also'),
    deployment('rollback', { outcome: 'Rolled back', recoveredAt: at + minute }),
    deployment('build', { outcome: 'Pipeline failed' }),
    deployment('stage', { environment: 'Staging' }),
  ]
  const c = catalog(rows, at + minute)
  assert.deepEqual(releaseSummary(c.deployments, c, 7), {
    releases: 2,
    frequency: 2,
    failures: 2,
    rollbacks: 1,
    unresolved: 1,
  })
  assert.equal(releaseSummary(c.deployments, c, 7, 'Staging').releases, 1)
  assert.equal(releaseSummary([first], c, 14).frequency, 0.5)
})

test('DORA retains the deployment scope and allows contributors without enabling the metrics library', () => {
  const query = 'service=auth&environment=Staging&days=7&team=R%26D'
  const path = '#/' + operationsPath('metrics', query)
  const route = contributorRoute(path)
  assert.equal(route.page.key, 'metrics')
  assert.equal(new URLSearchParams(route.page.insightQuery).get('team'), 'R&D')
  assert.equal(contributorRoute('#/metrics').page.key, 'home')
  const back = contributorRoute('#/' + operationsPath('deployments', route.page.insightQuery))
  assert.equal(back.page.deploymentQuery, query)
  const preset = deploymentPreset(back.page.deploymentQuery, [service], at)
  assert.deepEqual(preset.deployment, { ...event, environment: 'Staging', outcome: 'Deployed' })
  assert.equal(deploymentPreset('service=missing', [service], at).deployment.serviceId, '')
  const c = catalog([first, service], at)
  assert.equal(deploymentPeriod(query, day, c).days, 7)
  const custom = deploymentPeriod('from=' + day + '&to=' + day, day, c)
  assert.equal(custom.includes(at - 1), false)
  assert.equal(custom.includes(at), true)
  assert.equal(custom.includes(new Date('2026-03-09T00:00').getTime()), false)
})
