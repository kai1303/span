import { mockAgent } from './agent-browser-fixture.mjs'
// Run separately after the client and release API builds. All reads use local fixtures.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { fleetTopology } from '../src/domains/operations/infrastructure.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

const api = 'http://127.0.0.1:5188'
const base = api + '/api/v1/workspaces/personal'
const url = base + '/infrastructure/setup'
const json = async (path) => (await fetch(path)).json()
const headers = { 'Content-Type': 'application/json', 'If-Match': '"0"' }
const metrics = createServer((req, res) => {
  const q = new URL(req.url, api).searchParams.get('query')
  assert.match(q, /namespace="shop"/)
  const result = q.includes('ALERTS')
    ? [
        {
          metric: {
            service: 'ledger',
            alertname: 'HighLatency',
            slo: 'ledger-availability',
            error_budget: 'monthly',
          },
          value: [Date.now() / 1000, '1'],
        },
      ]
    : q.includes('traces_')
      ? [{ metric: { client: 'checkout', server: 'ledger' }, value: [Date.now() / 1000, '1'] }]
      : []
  res.end(JSON.stringify({ status: 'success', data: { resultType: 'vector', result } }))
})
metrics.listen(8428, '127.0.0.1')
await once(metrics, 'listening')
const dir = await mkdtemp(join(tmpdir(), 'span-discovery-'))
try {
  const svc = (name, labels = {}, namespace = 'shop') => ({
    metadata: { name, labels, namespace },
    spec: { selector: { app: name } },
  })
  const services = {
    items: [
      svc('checkout', { 'span.dev/team': 'Commerce', 'argocd.argoproj.io/instance': 'store' }),
      svc('ledger'),
      svc('billing', { team: 'Finance', owner: 'Platform' }),
      svc('kubernetes'),
      {
        metadata: { name: 'carrier', namespace: 'shop' },
        spec: { type: 'ExternalName', externalName: 'carrier.example.test' },
      },
      svc('private', {}, 'other'),
    ],
  }
  const deployments = {
    items: [
      {
        metadata: {
          name: 'checkout-api',
          uid: 'dep-1',
          annotations: {
            'span.dev/publishes-to': 'payments',
            'span.dev/depends-on': 'carrier',
            'span.dev/cache': 'redis://private',
          },
          namespace: 'shop',
          generation: 1,
          labels: { owner: 'Commerce' },
        },
        spec: {
          replicas: 2,
          template: {
            metadata: { labels: { app: 'checkout' } },
            spec: {
              containers: [{ env: [{ name: 'API_URL', value: 'http://ledger.shop.svc:80/private' }] }],
            },
          },
        },
        status: { availableReplicas: 1, observedGeneration: 1 },
      },
    ],
  }
  const owned = (name, uid, kind, owner) => ({
    name,
    uid,
    namespace: 'shop',
    ownerReferences: [{ controller: true, kind, uid: owner }],
  })
  const sets = { items: [{ metadata: owned('checkout-123', 'set-1', 'Deployment', 'dep-1') }] }
  const pods = {
    items: [
      {
        metadata: owned('checkout-123-abc', 'pod-1', 'ReplicaSet', 'set-1'),
        spec: { nodeName: 'worker-1', containers: [{ name: 'api', env: [{ value: 'private' }] }] },
      },
    ],
  }
  const application = {
    metadata: {
      name: 'store',
      namespace: 'argocd',
      annotations: { 'span.dev/on-call-rotation': 'commerce-primary' },
    },
    spec: { destination: { namespace: 'shop' } },
    status: { sync: { status: 'Synced', revision: 'ABC' }, health: { status: 'Degraded' } },
  }
  await writeFile(
    join(dir, 'kubectl'),
    `#!/bin/sh
case "$*" in
 "--context fixture --namespace shop --request-timeout=8s get services --ignore-not-found -o json") echo '${JSON.stringify(services)}';;
 "--context fixture --namespace shop --request-timeout=8s get deployments.apps --ignore-not-found -o json") echo '${JSON.stringify(deployments)}';;
 "--context fixture --namespace shop --request-timeout=8s get replicasets.apps --ignore-not-found -o json") echo '${JSON.stringify(sets)}';;
 "--context fixture --namespace shop --request-timeout=8s get pods --ignore-not-found -o json") echo '${JSON.stringify(pods)}';;
 "--context fixture --namespace argocd --request-timeout=8s get applications.argoproj.io store --ignore-not-found -o json") echo '${JSON.stringify(application)}';;
 *) exit 1;;
esac
`,
    { mode: 0o700 },
  )
  delete process.env.SPAN_INFRA_CONFIG
  process.env.PATH = dir + ':' + process.env.PATH
  await isolatedWorkspace(async (restart) => {
    for (const scope of ['ic', 'example', 'ic-example'])
      assert.equal((await fetch(url.replace('/personal/', '/' + scope + '/'))).status, 404)
    assert.equal((await json(url)).setup, null)
    assert.equal((await fetch(url, { method: 'DELETE', headers })).status, 428)
    const seed = await fetch(base + '/documents', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: 'guide', title: 'Preparation', body: 'Demo' }),
    })
    assert.equal(seed.status, 201, await seed.text())
    const server = await preview({
      configFile: false,
      preview: {
        host: '127.0.0.1',
        port: 5357,
        proxy: { '/api': { target: api, changeOrigin: true, headers: { Origin: api } } },
      },
    })
    const browser = await chromium.launch({
      executablePath:
        process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    })
    const page = await browser.newPage({ viewport: { width: 1050, height: 880 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(6000)
    let settings
    try {
      const site = server.resolvedUrls.local[0] + '?role=em#/'
      await mockAgent(page)
      await page.goto(site + 'integrations')
      const button = (name) => page.getByRole('button', { name, exact: true })
      await button('Connect infrastructure').click()
      const modal = page.getByRole('dialog')
      await modal.getByLabel('Kubernetes context').fill('fixture')
      await modal.getByLabel('Namespace', { exact: true }).fill('shop')
      await modal.getByLabel('Argo CD namespace').fill('argocd')
      await modal.getByLabel('VictoriaMetrics URL').fill('http://127.0.0.1:8428')
      await button('Enable discovery').click()
      await expect(modal).toContainText('3 services · 1 dependency')
      await expect(modal).toContainText('1 workload · 1 Argo CD match · 2 gaps')
      const report = await json(base + '/infrastructure')
      assert.equal(report.added, 3)
      assert.doesNotMatch(JSON.stringify(report), /private/)
      assert.ok(report.observations.some((o) => o.text === 'HighLatency'))
      assert.equal(report.observations.filter((o) => o.kind === 'dependsOn').length, 2)
      const data = await json(base)
      const model = knowledgeMap(
        data.data.items,
        [],
        fleetTopology(data.data.items, report, undefined, Date.now()),
      )
      for (const name of [
        'checkout-123-abc',
        'worker-1',
        'payments',
        'commerce-primary',
        'ledger-availability',
      ])
        assert.ok(
          model.all.some((e) => e.label.startsWith(name + ' · ')),
          name,
        )
      for (const relation of [
        'requiresExternal',
        'dnsTarget',
        'managesPod',
        'containsContainer',
        'flowOrigin',
        'flowDestination',
        'monitorsTarget',
        'errorBudget',
      ])
        assert.ok(
          model.links.some((e) => e.predicate === relation),
          relation,
        )
      assert.equal(data.revision, 2)
      assert.deepEqual(
        Object.fromEntries(
          data.data.items.filter((i) => i.service).map((s) => [s.title, s.service.teamName]),
        ),
        { checkout: 'Commerce', ledger: 'Unassigned', billing: 'Unassigned' },
      )
      if (process.env.CAPTURE) await modal.screenshot({ path: join(process.env.CAPTURE, 'discovery.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await button('Pause').click()
      await expect(modal).toContainText('Discovery paused')
      assert.equal((await json(base + '/infrastructure')).status, 'disabled')
      await button('Resume').click()
      await expect(modal).toContainText('3 services')
      assert.equal((await json(base + '/infrastructure')).added, 0)
      await button('Sync now').click()
      await expect(modal).toContainText('3 services')
      settings = (await json(url)).setup
      await button('Set up Grafana').click()
      await expect(modal).toContainText('Site URL')
      await page.keyboard.press('Escape')
      await page.goto(site + 'services')
      await expect(page.getByText('checkout', { exact: true }).first()).toBeVisible()
      await page.setViewportSize({ width: 1100, height: 900 })
      const messages = []
      await page.route('**/answers', (route) => {
        messages.push(route.request().postDataJSON())
        return route.fulfill({
          contentType: 'application/x-ndjson',
          body: '{"text":"Checked."}\n{"done":true}\n',
        })
      })
      await page.goto(site + 'knowledge?domain=Infrastructure')
      await page.reload()
      const pod = model.all.find((e) => e.type === 'pod')
      await expect(page.locator('[data-node=' + JSON.stringify(pod.id) + ']').first()).toBeVisible()
      await page.keyboard.press('Control+j')
      await page
        .getByRole('textbox', { name: 'Message', exact: true })
        .fill('Which node hosts checkout-123-abc?')
      await button('Send message').click()
      await expect.poll(() => messages.length).toBe(1)
      const path = messages[0].context.graphTrace.path
      assert.ok(
        path.some(
          (s) =>
            s.relation === 'scheduledOn' && s.source === 'Kubernetes' && s.to.title.startsWith('worker-1'),
        ),
        JSON.stringify(path),
      )
      assert.doesNotMatch(JSON.stringify(messages), /private|redis:\/\//)
      assert.deepEqual(errors, [])
    } catch (e) {
      console.log('Setup state', await json(url), errors)
      if (process.env.CAPTURE)
        await page.screenshot({ path: join(process.env.CAPTURE, 'discovery-failure.png') })
      throw e
    } finally {
      await browser.close()
      await server.close()
    }
    const data = await json(base)
    const checkout = data.data.items.find((s) => s.title === 'checkout')
    checkout.service.teamName = 'Manual'
    const edit = await fetch(base + '/services/' + checkout.id, {
      method: 'PUT',
      headers: { ...headers, 'If-Match': '"2"' },
      body: JSON.stringify(checkout),
    })
    assert.equal(edit.status, 200, await edit.text())
    await restart()
    await expect.poll(async () => (await json(url)).status).toBe('ready')
    assert.equal((await json(base)).revision, 3)
    assert.equal((await json(base)).data.items.find((s) => s.title === 'checkout').service.teamName, 'Manual')
    const timing = { GET: [], PUT: [], DELETE: [] }
    let tag = '"3"'
    let version = (await json(url)).version
    const call = async (method, body, expected = 200) => {
      const start = performance.now()
      const res = await fetch(url, {
        method,
        headers: { ...headers, 'If-Match': tag, 'X-Connection-Version': String(version) },
        body: JSON.stringify(body),
      })
      const raw = await res.text()
      const elapsed = performance.now() - start
      assert.equal(res.status, expected, raw)
      if (expected !== 200) return
      timing[method].push(elapsed)
      tag = res.headers.get('ETag')
      const info = JSON.parse(raw)
      version = info.version
      return info
    }
    version--
    await call('DELETE', undefined, 412)
    version++
    await call('PUT', { ...settings, registerServices: false }, 422)
    for (let n = 0; n < 100; n++) {
      assert.equal((await call('PUT', { ...settings, paused: true })).setup.paused, true)
      assert.equal((await call('GET')).setup.paused, true)
      assert.equal((await call('DELETE')).setup, null)
    }
    assert.equal((await json(base)).revision, 3)
    assert.equal((await json(base + '/infrastructure')).status, 'disabled')
    const failed = await fetch(url, {
      method: 'PUT',
      headers: { ...headers, 'If-Match': tag, 'X-Connection-Version': String(version) },
      body: JSON.stringify({ ...settings, context: 'missing' }),
    })
    assert.equal(failed.status, 200)
    await expect.poll(async () => (await json(url)).status).toBe('unavailable')
    assert.equal((await json(base)).revision, 3)
    for (const [method, times] of Object.entries(timing)) {
      times.sort((a, b) => a - b)
      console.log(
        'Setup',
        method,
        'n=100 · p50/p95/p99/max ms',
        [49, 94, 98, 99].map((i) => times[i].toFixed(2)),
        'misses',
        times.filter((t) => t >= 200).length,
      )
    }
  })
} finally {
  metrics.close()
  await rm(dir, { force: true, recursive: true })
}
