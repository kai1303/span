import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { paymentDrill } from '../src/domains/operations/sampleInfrastructure.ts'
import { sampleFleet } from '../src/domains/operations/sampleFleet.ts'
import { trackIncidents, recoveryReview } from '../src/domains/operations/incidentRecovery.ts'
import { investigate } from '../src/domains/operations/investigate.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { readRoute } from '../src/shell/navigation.ts'

const today = '2026-12-28'
const now = new Date(today + 'T09:40').getTime()
const [book, incident] = paymentDrill(now)
const items = [...exampleData(today).items, book, incident]
const replay = (phase, at = now) => sampleFleet(items, at, phase)
const review = (live, time = now) =>
  recoveryReview(incident, investigate(items, incident, live, time), live, time)
function collect(previous, time, patch = {}) {
  const live = { ...replay('verified', time), ...patch }
  live.recovery = trackIncidents(items, live, time, previous.recovery)
  return live
}
const entry = (history, id) =>
  history.find((h) => h.incident === incident.id).services.find((s) => s.id === 'ops-' + id)

test('recovery keeps both branches through a lead change and separates exposure from observed failure', () => {
  const live = replay('stabilized')
  const report = investigate(items, incident, live, now)
  assert.equal(report.blast.length, 1)
  const result = review(live)
  assert.equal(result.ready, false)
  assert.equal(result.verified, 2)
  assert.equal(result.services.length, 6)
  assert.deepEqual(
    result.services.filter((s) => s.exposureOnly).map((s) => s.id),
    ['ops-notify'],
  )
  assert.equal(entry(live.recovery, 'search').lastFailure, now - 120000)
  assert.equal(entry(live.recovery, 'build'), undefined)
  assert.doesNotMatch(JSON.stringify(live.recovery), /storage full|504 responses|Finance|Runner pool/)
  assert.equal(review(replay('verified')).ready, true)
  assert.equal(incident.incident.resolvedAt, undefined)
})

test('checks need fresh, distinct samples and matching resource health after the last failure', () => {
  const down = replay('cascade', now - 120000)
  const first = collect(down, now - 60000)
  assert.equal(review(first).verified, 0)
  const same = collect(first, now - 60000)
  assert.deepEqual(same.recovery, first.recovery)
  const cached = collect(first, now, { observations: first.observations })
  assert.equal(review(cached).verified, 0)
  const live = replay('verified')
  const noDb = collect(first, now, {
    observations: live.observations.filter((r) => r.name !== 'RDS · ledger-primary'),
  })
  assert.equal(review(noDb).verified, 5)
  assert.equal(review(noDb).ready, false)
  const early = collect(first, now - 40000)
  assert.equal(review(early).ready, false)
  const fresh = collect(first, now)
  assert.equal(review(fresh).ready, true)
  assert.equal(review(fresh, now - 15000).ready, true)
  assert.equal(review(fresh, now + 180001).ready, false)
  const wrong = collect(first, now, { namespace: 'other' })
  assert.equal(review(wrong).ready, false)
  const stale = collect(first, now, { status: 'stale' })
  assert.equal(review(stale).ready, false)
  const noAlerts = collect(first, now, { coverage: new Set(['Tempo']) })
  assert.equal(entry(noAlerts.recovery, 'search').status, 'Incomplete')
  assert.equal(review(noAlerts).ready, false)
  assert.equal(review(collect(first, now, { missing: ['Grafana'] })).verified, 0)
  const noMapping = collect(first, now, { services: live.services.filter((s) => s.id !== 'ops-search') })
  assert.equal(review(noMapping).ready, false)
  const incomplete = collect(first, now, {
    observations: [...live.observations, { service: 'ops-search', kind: 'gap', source: 'Kubernetes' }],
  })
  assert.equal(review(incomplete).ready, false)
})

test('a previously verified service outside the current path relapses and needs two new checks', () => {
  const healthy = replay('verified', now - 180000)
  const returning = collect(healthy, now - 120000, {
    observations: [
      ...healthy.observations,
      { service: 'ops-search', source: 'Grafana', kind: 'alert', unhealthy: true, text: 'Stale index' },
    ],
  })
  assert.equal(entry(returning.recovery, 'search').status, 'Failing')
  assert.equal(review(returning).ready, false)
  const one = collect(returning, now - 60000)
  assert.equal(entry(one.recovery, 'search').status, 'Checking')
  assert.equal(review(one).ready, false)
  assert.equal(review(collect(one, now)).ready, true)
})

test('new incident occurrence, changed environment and resolved event never inherit closure approval', () => {
  const live = replay('verified')
  const replace = (changes) =>
    trackIncidents(
      [...items.slice(0, -1), { ...incident, incident: { ...incident.incident, ...changes } }],
      live,
      now,
      live.recovery,
    )
  assert.ok(!replace({ resolvedAt: now }).some((h) => h.incident === incident.id))
  assert.ok(!replace({ environment: 'Staging' }).some((h) => h.incident === incident.id))
  const newEvent = replace({ at: now - 100 })
  assert.equal(entry(newEvent, 'payments').status, 'No evidence')
  assert.equal(entry(newEvent, 'search'), undefined)
  assert.equal(review({ ...live, recovery: undefined }).ready, false)
})

test('agent includes recovery for the focused incident even on a short closure question', () => {
  for (const phase of ['cascade', 'stabilized', 'verified']) {
    const monitoring = replay(phase)
    const source = {
      role: 'em',
      observationTime: now,
      today,
      items,
      monitoring,
      item: incident,
      page: readRoute('#/incidents/' + incident.id).page,
    }
    const body = requestBody(source, { attached: true, question: 'Can we close it?', history: [] }, 'codex')
    const result = body.context.graphTrace.incident.recovery
    assert.equal(result.total, 6)
    assert.equal(result.decision, phase === 'verified' ? 'Ready for review' : 'Hold closure')
    assert.ok(JSON.stringify(body.context).length <= 10500)
  }
})
