import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../src/domains/operations/catalog.ts'
import { reportable } from '../src/domains/insights/privacy.ts'
import { incidentOrigins, originPaths } from '../src/domains/insights/incidentOrigins.ts'
import { sankeyLayout } from '../src/design-system/home/sankey.ts'

const now = Date.parse('2026-12-26T18:00:00Z')
const service = {
  id: 'api',
  kind: 'service',
  title: 'API',
  service: { teamName: 'Core', repository: 'https://github.com/Demo/API.git' },
}
const event = { serviceId: 'api', environment: 'Production' }
const deployment = { ...event, revision: 'a123456', at: now - 10000, outcome: 'Deployed' }
const release = { kind: 'deployment', id: 'release', deployment }
const pr = { repo: 'demo/api', number: 7, sha: 'a12345678', merged: (now - 30000) / 1000 }
const incident = { ...event, at: now - 5000, resolvedAt: now, causedBy: 'release' }
const outage = { kind: 'incident', id: 'outage', incident }
const task = { kind: 'issue', id: 'change', labels: ['DEMO/API#7', 'demo/api#7'] }
function trace(items, pulls = [pr]) {
  const ops = catalog(reportable([service, ...items]), now)
  return incidentOrigins(ops, ops.incidents, pulls, now)
}

test('an incident counts once with multiple explicit tasks and fixes. Follow-ups are separate', () => {
  const fix = { kind: 'deployment', id: 'patch', deployment: { ...deployment, at: now, fixes: 'outage' } }
  const rows = trace([
    release,
    outage,
    task,
    { ...task, id: 'second' },
    { ...task, id: 'follow', sourceId: 'outage' },
    fix,
    { ...fix, id: 'patch-2' },
    { ...fix, id: 'failed', deployment: { ...fix.deployment, outcome: 'Pipeline failed' } },
    { ...task, id: 'private', sourceId: 'note' },
    { kind: 'growth', id: 'note' },
  ])
  const [one] = rows
  assert.equal(one.depth, 'Linked task')
  assert.equal(one.pull, pr)
  assert.equal(one.elapsed, 5000)
  assert.deepEqual(
    one.linked.map((r) => r.id),
    ['change', 'second'],
  )
  assert.deepEqual(
    one.follow.map((r) => r.id),
    ['follow'],
  )
  assert.equal(one.patches.length, 2)
  assert.equal(one.state, 'Resolved · fix linked')
  const layout = sankeyLayout(originPaths(rows))
  for (const stage of layout.stages)
    assert.deepEqual(
      stage.flatMap((n) => n.ids),
      ['outage'],
    )
})

test('a missing cause or a canceled, mismatched, failed or later deployment cannot supply a PR', () => {
  for (const overrides of [
    { serviceId: 'other' },
    { environment: 'Staging' },
    { outcome: 'Pipeline failed' },
    { at: now },
  ]) {
    const [one] = trace([outage, task, { ...release, deployment: { ...deployment, ...overrides } }])
    assert.equal(one.cause, undefined)
    assert.equal(one.pull, undefined)
    assert.equal(one.depth, 'No release link')
  }
  assert.equal(trace([outage, { ...release, status: 'Canceled' }])[0].cause, undefined)
  assert.equal(
    trace([release, { ...outage, incident: { ...incident, causedBy: undefined } }])[0].cause,
    undefined,
  )
  assert.deepEqual(trace([{ ...outage, incident: { ...incident, environment: 'Staging' } }]), [])
  assert.deepEqual(trace([{ ...outage, incident: { ...incident, at: now + 1 } }]), [])
})

test('require one sampled merge in the correct repository before deployment. Rollbacks remain traceable', () => {
  const [ambiguous] = trace([release, outage, task], [pr, { ...pr, number: 8 }])
  assert.match(ambiguous.gap, /Multiple/)
  assert.equal(ambiguous.linked.length, 0)
  assert.equal(trace([release, outage], [{ ...pr, repo: 'other/api' }])[0].depth, 'Deployment')
  assert.match(trace([release, outage], [{ ...pr, merged: now / 1000 }])[0].gap, /after deployment/)
  for (const revision of ['#7', 'DEMO/API#7']) {
    const [one] = trace([
      outage,
      { ...release, deployment: { ...deployment, revision, outcome: 'Rolled back' } },
    ])
    assert.equal(one.depth, 'Pull request')
    assert.equal(one.state, 'Resolved · rollback')
    assert.match(one.gap, /No task/)
  }
})
