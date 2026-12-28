import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../src/domains/operations/catalog.ts'
import { traceRelease } from '../src/domains/operations/releaseTrace.ts'
import { releaseTimeline } from '../src/domains/operations/timeline.ts'

const service = {
  kind: 'service',
  id: 'api',
  service: { teamName: 'Core', repository: 'https://github.com/Acme/API.git' },
}
const deployment = {
  serviceId: 'api',
  at: 9000,
  committedAt: 4000,
  environment: 'Production',
  revision: 'abcdef0',
  outcome: 'Deployed',
}
const release = { id: 'ship', kind: 'deployment', deployment }
const pull = { repo: 'acme/api', number: 42, sha: 'abcdef01234', merged: 7 }
const task = { id: 'task', kind: 'issue', labels: [' ACME/API#42 ', 'acme/api#42'] }
const incident = {
  id: 'outage',
  kind: 'incident',
  incident: { serviceId: 'api', environment: 'Production', causedBy: 'ship', severity: 'SEV1', at: 9500 },
}
const now = 10000
test('the release timeline keeps commit, PR merge, deployment and linked incident in chronological order', () => {
  const items = [service, release, incident, task]
  const trace = traceRelease(release, service, items, [pull], now)
  assert.deepEqual(trace.tasks, [task])
  const steps = releaseTimeline(release, catalog(items, now), trace.pull)
  assert.deepEqual(
    steps.map((s) => [s.kind, s.at]),
    [
      ['commit', 4000],
      ['merge', 7000],
      ['release', 9000],
      ['incident', 9500],
    ],
  )
})
test('do not infer task links from private, canceled, orphaned, follow-up or unrelated work', () => {
  const items = [
    service,
    release,
    incident,
    task,
    { ...task, id: 'private', sourceId: 'growth' },
    { kind: 'growth', id: 'growth' },
    { ...task, id: 'canceled', status: 'Canceled' },
    { ...task, id: 'missing', sourceId: 'deleted' },
    { ...task, id: 'follow', sourceId: 'ship' },
    { ...task, id: 'incident-follow', sourceId: 'outage' },
    { ...task, id: 'other', labels: ['other/api#42'] },
  ]
  for (const revision of ['#42', 'Acme/API#42', 'abcdef0']) {
    const row = { ...release, deployment: { ...deployment, revision, outcome: 'Rolled back' } }
    const trace = traceRelease(row, service, items, [pull, { ...pull, repo: 'other/api' }], now)
    assert.deepEqual(trace.tasks, [task])
  }
})
test('ambiguous, future, failed and mismatched evidence stays unlinked', () => {
  for (const [fields, pulls] of [
    [{}, [pull, { ...pull, number: 11 }]],
    [{}, [{ ...pull, merged: 10 }]],
    [{}, [{ ...pull, repo: 'other/api' }]],
    [{ serviceId: 'other' }, [pull]],
    [{ at: now + 1 }, [pull]],
    [{ revision: '' }, [pull]],
    [{ outcome: 'Pipeline failed' }, [pull]],
  ]) {
    const result = traceRelease(
      { ...release, deployment: { ...deployment, ...fields } },
      service,
      [task],
      pulls,
      now,
    )
    assert.ok(result.gap)
    assert.equal(result.pull, undefined)
    assert.deepEqual(result.tasks, [])
  }
})
