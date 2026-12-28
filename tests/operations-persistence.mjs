import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { ingestEvent } from '../server/ingestion/operations.mjs'
import { catalog } from '../src/domains/operations/catalog.ts'
import { dora } from '../src/domains/operations/dora.ts'
import { draftItem } from '../src/workspace.ts'

const base = 'http://127.0.0.1:5188/api/v1/workspaces/personal'
const send = (event) => ingestEvent(event, 'personal', 5188)
const snapshot = async () => await (await fetch(base)).json()
async function write(method, path, body, status) {
  const response = await fetch(base + '/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'If-Match': JSON.stringify(String((await snapshot()).revision)),
    },
    body: JSON.stringify(body),
  })
  assert.equal(response.status, status, await response.text())
}
await isolatedWorkspace(async (restart) => {
  const service = { id: 'checkout', title: 'Checkout', service: { tier: 'Critical', teamName: 'Commerce' } }
  await write('POST', 'services', service, 201)
  const at = new Date('2026-03-08T00:00').getTime()
  const event = { serviceId: 'checkout', environment: 'Production', at }
  const release = {
    id: 'r1',
    title: 'v1',
    deployment: { ...event, committedAt: at - 300000, outcome: 'Deployed' },
  }
  const outage = { id: 'i1', title: 'High latency', incident: { ...event, severity: 'SEV2', causedBy: 'r1' } }
  assert.equal(await send(release), 'created')
  assert.equal(await send(release), 'unchanged')
  await assert.rejects(
    send({ ...release, deployment: { ...release.deployment, at: at + 100 } }),
    /already used/,
  )
  await write(
    'POST',
    'incidents',
    { ...outage, incident: { ...outage.incident, environment: 'Staging' } },
    422,
  )
  await write(
    'POST',
    'imports',
    {
      items: [
        { ...draftItem('incident'), ...outage, incident: { ...outage.incident, serviceId: 'missing' } },
      ],
      descriptions: {},
    },
    422,
  )
  assert.equal(await send(outage), 'created')
  await write(
    'PATCH',
    'deployments/r1',
    { deployment: { ...release.deployment, environment: 'Staging' } },
    422,
  )
  await write('DELETE', 'services/checkout', undefined, 409)
  await write('DELETE', 'deployments/r1', undefined, 409)
  const fix = {
    id: 'r2',
    title: 'v2',
    deployment: { ...event, at: at + 120000, outcome: 'Deployed', fixes: 'i1' },
  }
  await write(
    'POST',
    'deployments',
    {
      ...fix,
      deployment: { ...fix.deployment, outcome: 'Pipeline failed' },
    },
    422,
  )
  assert.equal(await send(fix), 'created')
  await write('DELETE', 'incidents/i1', undefined, 409)
  assert.equal(await send({ id: 'i1', resolvedAt: at + 180000 }), 'updated')
  await restart()
  assert.equal(await send({ id: 'i1', resolvedAt: at + 180000 }), 'unchanged')
  assert.equal(await send(outage), 'unchanged')
  const c = catalog((await snapshot()).data.items, at + 180000)
  assert.equal(c.open.size, 0)
  assert.deepEqual(dora(c, '2026-03-08', 7).values, [2, 300000, 50, 180000, 50])
  assert.equal((await (await fetch(base.replace('personal', 'example'))).json()).data.items.length, 0)
  console.log(
    'Operations persisted across restart. Event retries, protected links, isolated examples and DORA calculations passed.',
  )
})
