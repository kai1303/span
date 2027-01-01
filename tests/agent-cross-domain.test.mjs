import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleFleet } from '../src/domains/operations/sampleFleet.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { graphAnswer } from '../src/shell/agentGraphAnswer.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { proof } from './graph-retrieval-fixture.mjs'

const today = '2026-12-29'
const { items } = exampleData(today)
const source = {
  items,
  today,
  example: true,
  role: 'em',
  monitoring: sampleFleet(items, Date.parse(today + 'T09:40')),
  page: readRoute('#/knowledge').page,
}
const claims = [
  proof('a', 'Commerce group', 'team', 'maintains', 'Payment gateway', 'service', {
    objectId: 'ops-payments',
  }),
  proof('b', 'Platform group', 'team', 'maintains', 'Event stream', 'service', { objectId: 'ops-events' }),
  proof('d', 'Commerce group', 'team', 'is part of', 'Engineering', 'department'),
  proof('c', 'Commerce group', 'team', 'is responsible for', 'Payment migration', 'project', {
    objectId: 'migrate',
  }),
]
function ask(question, patch = {}) {
  const c = requestBody(
    { ...source, claims, ...patch },
    { attached: true, question, history: [] },
    'codex',
  ).context
  assert.ok(JSON.stringify(c).length <= 10500)
  return c
}
const steps = (c) =>
  c.graphTrace?.path.map(
    (s) => s.from.title.split(' · ')[0] + ' ' + s.relation + ' ' + s.to.title.split(' · ')[0],
  ) ?? []

test('pod ownership follows runtime evidence without including other workloads on the same node', () => {
  const q = 'Which node hosts payments-prod-2, which container runs the service and who maintains it?'
  const c = ask(q)
  const path = steps(c).join('\n')
  assert.match(path, /scheduledOn worker-east-4/)
  assert.match(path, /authorization-router runsService Payment gateway/)
  assert.match(path, /Commerce group maintains Payment gateway/)
  assert.doesNotMatch(path, /build-prod|telemetry runsService/)
  assert.doesNotMatch(JSON.stringify(ask(q, { role: 'ic' })), /authorization-router/)
})
test('direct queue coverage retains both consumer owners, excludes publisher and rechecks approvals', () => {
  const q = 'Which services consume order-events and which team maintains each consumer?'
  const c = ask(q)
  const path = steps(c).join('\n')
  assert.match(path, /Commerce group maintains Payment gateway/)
  assert.match(path, /Platform group maintains Event stream/)
  assert.doesNotMatch(path, /publishesTo|dependsOn/)
  for (const fact of c.knowledge) assert.equal(c.graphTrace.path[fact.steps[0] - 1].from.title, fact.subject)
  const removed = ask(q, { claims: claims.map((v) => (v.id === 'b' ? { ...v, approved: false } : v)) })
  assert.doesNotMatch(JSON.stringify(removed), /Platform group/)
  assert.equal(graphAnswer(removed, q), undefined)
})
test('compare incident causes on both roots without confusing releases with fixes', () => {
  const q =
    'Compare Consumer lag above threshold and Event delivery delayed. Give the affected service, recorded cause and deployment for each.'
  const c = ask(q)
  const path = steps(c).join('\n')
  assert.match(path, /Consumer lag above threshold incidentCause partition-skew/)
  assert.match(path, /Event delivery delayed incidentCause schema-mismatch/)
  assert.equal(c.graphTrace.path.filter((s) => s.relation === 'causedBy').length, 2)
  assert.equal(c.graphTrace.path.filter((s) => s.relation === 'affects').length, 2)
  assert.equal(graphAnswer(c, q), undefined)
})
test('two roots may share a team without traversing its unrelated services', () => {
  const c = ask(
    'Compare the teams responsible for Payment migration and maintaining Payment gateway. Which department?',
  )
  const path = steps(c).join('\n')
  assert.match(path, /Commerce group responsibleFor Payment migration/)
  assert.match(path, /Commerce group maintains Payment gateway/)
  assert.match(path, /Commerce group partOf Engineering/)
  assert.doesNotMatch(path, /Event stream/)
})
test('a proposed deployment does not displace the actual causal version', () => {
  const c = ask('Did v2.44.0 cause Runner pool exhausted? Which service and version were recorded?')
  assert.match(steps(c).join('\n'), /Runner pool exhausted causedBy v2\.4\.0/)
  assert.doesNotMatch(steps(c).join('\n'), /causedBy v2\.44\.0/)
})

test('deployment context does not compete with the named defect or hide its detection and fix', () => {
  const facts = [
    proof('run', 'Checkout smoke', 'test run', 'detected', 'Missing basket', 'defect'),
    proof('patch', 'web/checkout#77', 'pull request', 'resolves', 'Missing basket', 'defect'),
    proof('deploy', 'v2.47.0', 'deployment', 'targets', 'Production', 'environment', {
      subjectId: 'ops-release-4',
    }),
  ]
  const c = ask(
    'For Missing basket, trace the defect from the test run to the fixing PR and production service.',
    { claims: facts },
  )
  assert.equal(c.graphTrace.origin.title, 'Missing basket')
  assert.deepEqual(steps(c).slice(0, 2), [
    'Checkout smoke foundDefect Missing basket',
    'web/checkout#77 resolvesDefect Missing basket',
  ])
})

test('quick answers require every requested runtime, consumer and incident link', () => {
  for (const [q, link, expected] of [
    [
      'Trace payments-prod-2 from its host node to the runtime container and service. Which team maintains it?',
      'runsService',
      /Commerce group/,
    ],
    [
      'Which node hosts payments-prod-2, which container runs the service and who maintains it?',
      'runsService',
      /Commerce group/,
    ],
    [
      'Which services consume order-events and which team maintains each consumer?',
      'maintains',
      /Platform group/,
    ],
    [
      'What fixed Runners unable to claim jobs? Give the recovery deployment, root cause and postmortem.',
      'fixes',
      /v2\.36\.1/,
    ],
  ]) {
    const c = ask(q)
    assert.match(graphAnswer(c, q), expected)
    c.graphTrace.partial = true
    assert.equal(graphAnswer(c, q), undefined)
    c.graphTrace.partial = false
    c.graphTrace.path = c.graphTrace.path.filter((e) => e.relation !== link)
    assert.equal(graphAnswer(c, q), undefined)
  }
})
test('asking for both ownership relationships retains team edges over a generic path', () => {
  const c = ask(
    'Is the team maintaining Payment gateway also responsible for Payment migration? Show both relationships and its department.',
  )
  assert.match(steps(c).join(' '), /Commerce group maintains Payment gateway/)
  assert.match(steps(c).join(' '), /Commerce group responsibleFor Payment migration/)
  assert.match(steps(c).join(' '), /Commerce group partOf Engineering/)
})

test('a follow-up about indirect evidence does not replace the original queue comparison with a path', () => {
  const c = ask(
    'Which services publish to and consume from payment-captured and receipt-requests? Is a direct call between the publishers proven?',
  )
  const path = steps(c).join('\n')
  assert.match(path, /Event stream publishesTo receipt-requests/)
  assert.match(path, /Payment gateway publishesTo payment-captured/)
  assert.match(path, /Notifications consumesFrom receipt-requests/)
  assert.match(path, /Notifications consumesFrom payment-captured/)
  assert.equal(ask('What is the path between payment-captured and receipt-requests?').graphTrace.mode, 'Path')
})

test('a joint queue question preserves shared maintenance links within eight edges', () => {
  const path = steps(
    ask(
      'What services publish to journal-posted and release-events, which service consumes both and who maintains it?',
    ),
  )
  assert.ok(path.length <= 8)
  assert.ok(path.includes('Platform group maintains Event stream'))
  assert.ok(!path.some((name) => name.includes('ownedBy')))
})

test('queue ownership includes both an individual and a team for each of three services', () => {
  const c = ask(
    'Which services publish to and consume payment-captured, who owns each and which teams maintain them?',
    {
      claims: [
        ...claims,
        proof('financial', 'Finance group', 'team', 'maintains', 'Ledger', 'service', {
          objectId: 'ops-ledger',
        }),
        proof('messaging', 'Engagement group', 'team', 'maintains', 'Notifications', 'service', {
          objectId: 'ops-notify',
        }),
      ],
    },
  )
  const path = steps(c)
  for (const service of ['Payment gateway', 'Ledger', 'Notifications']) {
    assert.ok(
      path.some((edge) => edge.endsWith(' maintains ' + service)),
      path.join('\n'),
    )
    assert.ok(
      path.some((edge) => edge.startsWith(service + ' ownedBy ')),
      path.join('\n'),
    )
  }
  assert.equal(c.graphTrace.partial, false)
})

test('an explicitly requested flag survives a crowded lifecycle trace', () => {
  const feature = 'Basket continuity'
  const facts = [
    ...Array.from({ length: 30 }, (_, i) =>
      proof('v' + i, 'Release ' + i, 'release', 'includes', feature, 'feature'),
    ),
    proof('gate', 'basket-switch', 'feature flag', 'controls', feature, 'feature'),
  ]
  const path = steps(
    ask('Which flag controls Basket continuity and which release shipped it?', { claims: facts }),
  )
  assert.ok(path.includes('basket-switch controlsFeature Basket continuity'), path.join('\n'))
  assert.ok(path.length <= 24)
})

test('an explicit PR author and controlling flag precede incidental release context', () => {
  const examples = [
    ['feature flag', 'basket-toggle', 'controlsFeature', 'feature', 'Basket continuity'],
    ['feature', 'Basket continuity', 'satisfies', 'requirement', 'Restore a cart'],
    ['pull request', 'basket/ui#12', 'implements', 'requirement', 'Restore a cart'],
    ['release', 'Release 5', 'includesFeature', 'feature', 'Basket continuity'],
  ]
  const path = steps(
    ask('For Basket continuity, give the flag, PR author and production release.', {
      development: { now: Date.parse(today), pulls: [], examples },
      claims: [
        proof('a', 'Maya Chen', 'person', 'authored', 'basket/ui#12', 'pull request', { subjectId: 'maya' }),
      ],
    }),
  )
  assert.ok(path.includes('Maya Chen authored basket/ui#12'), path.join('\n'))
  assert.ok(
    path.indexOf('Maya Chen authored basket/ui#12') <
      path.indexOf('Release 5 includesFeature Basket continuity'),
  )
  assert.ok(path.includes('basket-toggle controlsFeature Basket continuity'))
})
