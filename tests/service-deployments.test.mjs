import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../src/domains/operations/catalog.ts'
import {
  serviceHistory,
  releaseForService,
  serviceView,
  servicePath,
} from '../src/domains/operations/service.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { readRoute } from '../src/shell/navigation.ts'

const api = {
  id: 'api',
  title: 'API',
  projectId: 'launch',
  service: { teamName: 'Commerce', dependencies: ['db'] },
}
const db = { id: 'db', title: 'Database', service: { teamName: 'Platform' } }
function release(id, at, environment = 'Production', outcome = 'Deployed', serviceId = 'api') {
  return { id, title: id, deployment: { at, environment, outcome, serviceId } }
}

test('current versions are scoped to each service and environment, independent of list filters', () => {
  const records = [
    api,
    db,
    release('v1', 1),
    release('v2', 2),
    release('v3', 3, 'Staging'),
    release('v4', 4, 'Development', 'Intervention required'),
    release('v5', 5, 'Production', 'Pipeline failed'),
    release('unrelated', 6, 'Production', 'Deployed', 'db'),
    release('upcoming', 8),
    { id: 'open', incident: { serviceId: 'api', environment: 'Production', at: 5, causedBy: 'v2' } },
    { id: 'other', incident: { serviceId: 'db', environment: 'Production', at: 5 } },
  ]
  const c = catalog(records, 7)
  const history = serviceHistory(c, 'api')
  assert.deepEqual(
    history.versions.map((r) => r.current?.id),
    ['v2', 'v3', 'v4'],
  )
  assert.equal(history.releases.length, 6)
  assert.deepEqual(
    history.incidents.map((r) => r.id),
    ['open'],
  )
  assert.deepEqual(history.dependencies, [db])
  assert.deepEqual(serviceHistory(c, 'db').dependents, [api])
  assert.equal(serviceHistory(catalog(records, 8), 'api').versions[0].current.id, 'upcoming')
})

test('rollback shows an inferred previous release, never the withdrawn version or a failed attempt', () => {
  const previous = release('prior', 1)
  const withdrawn = release('withdrawn', 2, 'Production', 'Rolled back')
  const attempt = release('failed', 3, 'Production', 'Pipeline failed')
  const [prod, stage] = serviceHistory(catalog([previous, withdrawn, attempt], 4), 'api').versions
  assert.equal(prod.current, previous)
  assert.equal(prod.rollback, withdrawn)
  assert.equal(stage.current, undefined)
  assert.equal(serviceHistory(catalog([withdrawn], 4), 'api').versions[0].current, undefined)
  const [tie] = serviceHistory(catalog([previous, release('tie', 1)], 4), 'api').versions
  assert.equal(tie.ambiguous, true)
  assert.equal(tie.current, undefined)
})

test('service tabs support both roles and release drafts inherit the service and project', () => {
  const path = servicePath('api', 'Deployments', 'environment=Staging')
  for (const route of [readRoute, contributorRoute]) {
    const { page, id } = route('#/' + path)
    assert.equal(id, 'api')
    assert.deepEqual(serviceView(page.serviceQuery), { tab: 'Deployments', environment: 'Staging' })
    assert.equal(serviceView('tab=unknown').tab, 'Overview')
  }
  assert.deepEqual(releaseForService(api, 'Staging', 123456), {
    deployment: { serviceId: 'api', environment: 'Staging', at: 120000, outcome: 'Deployed' },
    projectId: 'launch',
  })
})
