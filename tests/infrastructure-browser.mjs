import { mockAgent } from './agent-browser-fixture.mjs'
// Run after building the client and release API. No live infrastructure or personal data.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

const dir = await mkdtemp(join(tmpdir(), 'span-test-'))
const api = 'http://127.0.0.1:5188'
const base = api + '/api/v1/workspaces/personal'
let cascading = true
const metrics = createServer((req, res) => {
  const q = new URL(req.url, api).searchParams.get('query')
  assert.equal(req.method, 'GET')
  assert.match(q, /namespace="shop"/)
  const metric = !cascading
    ? undefined
    : q.includes('traces_')
      ? { client: 'gateway', server: 'ledger' }
      : q.includes('ALERTS')
        ? { service: 'ledger', alertname: 'ConnectionPoolExhausted' }
        : undefined
  res.end(
    JSON.stringify({
      status: 'success',
      data: { resultType: 'vector', result: metric ? [{ metric, value: [Date.now() / 1000, '1'] }] : [] },
    }),
  )
})
metrics.listen(0, '127.0.0.1')
await once(metrics, 'listening')
try {
  const deployment = {
    metadata: { name: 'checkout', namespace: 'shop', generation: 1 },
    spec: {
      replicas: 2,
      template: {
        spec: {
          containers: [
            {
              env: [
                { name: 'API_URL', value: 'http://gateway.shop.svc:80/private' },
                { name: 'TOKEN', value: 'private' },
              ],
            },
          ],
        },
      },
    },
    status: { observedGeneration: 1, availableReplicas: 2 },
  }
  const app = {
    metadata: { name: 'ledger-production', namespace: 'argocd' },
    spec: { destination: { namespace: 'shop' } },
    status: { health: { status: 'Degraded' }, sync: { status: 'Synced', revision: 'v123' } },
  }
  await writeFile(
    join(dir, 'kubectl'),
    `#!/bin/sh
case "$*" in
 "--context demo --namespace shop --request-timeout=8s get deployments.apps checkout --ignore-not-found -o json") echo '${JSON.stringify(deployment)}';;
 "--context demo --namespace argocd --request-timeout=8s get applications.argoproj.io ledger-production --ignore-not-found -o json") echo '${JSON.stringify(app)}';;
 *) exit 1;;
esac
`,
    { mode: 0o700 },
  )
  process.env.PATH = dir + ':' + process.env.PATH
  process.env.SPAN_INFRA_CONFIG = join(dir, 'config.json')
  await writeFile(
    process.env.SPAN_INFRA_CONFIG,
    JSON.stringify({
      context: 'demo',
      environment: 'Production',
      namespace: 'shop',
      argoNamespace: 'argocd',
      metricsUrl: 'http://127.0.0.1:' + metrics.address().port,
      services: [
        { id: 'checkout', name: 'checkout', deployment: 'checkout' },
        { id: 'gateway', name: 'gateway' },
        { id: 'ledger', name: 'ledger', application: 'ledger-production' },
      ],
    }),
  )
  await isolatedWorkspace(async (restart) => {
    let version = 0
    async function seed(kind, body) {
      const result = await fetch(base + '/' + kind, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'If-Match': '"' + version + '"' },
        body: JSON.stringify(body),
      })
      assert.equal(result.status, 201, await result.text())
      version++
    }
    for (const [id, title, teamName] of [
      ['checkout', 'Checkout', 'Commerce'],
      ['gateway', 'Gateway', 'Payments'],
      ['ledger', 'Ledger', 'Finance'],
    ])
      await seed('services', { id, title, service: { tier: 'Critical', teamName } })
    await seed('incidents', {
      id: 'outage',
      title: 'Slow checkout',
      incident: {
        at: Date.now() - 60000,
        environment: 'Production',
        serviceId: 'checkout',
        severity: 'SEV2',
      },
    })
    await seed('documents', {
      id: 'playbook',
      title: 'Runbook: Database',
      body: 'Service: ledger\nEnvironment: Production\n## Symptoms\nConnection saturation\n## Diagnostics\nCheck pool capacity.\n## Recovery\nAsk Finance to review the last release.\n## Verification\nConfirm errors have cleared.',
    })
    await restart()
    const url = base + '/infrastructure'
    await expect.poll(async () => (await (await fetch(url)).json()).status).toBe('ready')
    const history = (await (await fetch(url)).json()).recovery
    assert.deepEqual(history?.[0]?.services.map((s) => s.id).sort(), ['checkout', 'gateway', 'ledger'])
    assert.doesNotMatch(JSON.stringify(history), /ConnectionPoolExhausted|private/)
    const setup = await fetch(url + '/setup')
    const state = await setup.json()
    assert.equal(state.managed, true)
    assert.equal(
      (
        await fetch(url + '/setup', {
          method: 'DELETE',
          headers: { 'If-Match': setup.headers.get('etag'), 'X-Connection-Version': String(state.version) },
        })
      ).status,
      409,
    )
    const times = []
    for (let n = 0; n < 100; n++) {
      const start = performance.now()
      const response = await fetch(url)
      const raw = await response.text()
      times.push(performance.now() - start)
      assert.equal(response.status, 200)
      assert.doesNotMatch(raw, /private/)
      const data = JSON.parse(raw)
      assert.deepEqual(data.missing, [])
      assert.equal(data.observations.length, 5)
    }
    times.sort((a, b) => a - b)
    console.log(
      'Infrastructure GET n=100 · p50/p95/p99/max ms',
      [49, 94, 98, 99].map((i) => times[i].toFixed(2)),
      'misses',
      times.filter((t) => t >= 200).length,
    )
    assert.equal((await fetch(url, { method: 'POST' })).status, 405)
    assert.equal((await fetch(url + '?context=other')).status, 422)
    for (const scope of ['ic', 'example', 'ic-example'])
      assert.equal((await fetch(url.replace('/personal/', '/' + scope + '/'))).status, 404)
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
    try {
      const page = await browser.newPage({ viewport: { width: 1160, height: 1320 }, reducedMotion: 'reduce' })
      page.setDefaultTimeout(5500)
      await page.route('**/integrations/apps/feeds/insights', (r) =>
        r.fulfill({
          json: {
            grafana: {
              synced: Math.floor(Date.now() / 1000),
              paused: false,
              error: null,
              followUp: false,
              rows: [
                {
                  title: 'LedgerPoolPressure',
                  detail: 'active · service=ledger · namespace=shop · severity=warning',
                  url: '',
                  body: '',
                },
              ],
            },
          },
        }),
      )
      const outbound = []
      await page.route('**/answers', (r) => {
        outbound.push('answers')
        return r.abort()
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const site = server.resolvedUrls.local[0] + '?role=em#/'
      await mockAgent(page)
      await page.goto(site + 'incidents/outage')
      const panel = page.getByRole('region', { name: 'Infrastructure investigation' })
      await expect(panel).toContainText('Investigate first · Ledger')
      for (const text of [
        'Checkout → Gateway → Ledger',
        'Hold closure',
        '0 of 3 verified',
        'Potential blast radius · 2',
        'Ask Finance',
        'Confirm errors',
        'Degraded',
        '2/2 replicas available',
        'Grafana · LedgerPoolPressure',
      ])
        await expect(panel).toContainText(text)
      if (process.env.CAPTURE)
        await panel.screenshot({ path: join(process.env.CAPTURE, 'investigation.png') })
      await page.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await page.goto(site + 'incidents')
      await page.getByRole('button', { name: /Ledger.*Investigate/ }).click()
      await expect(panel).toContainText('ConnectionPoolExhausted')
      await page.goto(site + 'services/checkout?tab=dependencies')
      await expect(panel).toContainText('Investigate first · Ledger')
      await page.setViewportSize({ width: 1160, height: 930 })
      const button = (name) => page.getByRole('button', { name, exact: true })
      await button('Agent').click()
      await button('Investigate infrastructure').click()
      await button('Send message').click()
      await expect(page.getByRole('log')).toContainText('Ask Finance')
      assert.deepEqual(outbound, [])
      assert.deepEqual(errors, [])
      assert.equal((await (await fetch(base)).json()).revision, version)
    } finally {
      await browser.close()
      await server.close()
    }
    // Remove the sampled dependency and restart with the same isolated ClickHouse database.
    cascading = false
    await restart()
    await expect.poll(async () => (await (await fetch(url)).json()).status).toBe('ready')
    const latest = await (await fetch(url)).json()
    assert.ok(!latest.observations.some((row) => row.source === 'VictoriaMetrics'))
    assert.deepEqual(
      latest.recovery[0].services.map((s) => [s.id, s.firstSeen]),
      history[0].services.map((s) => [s.id, s.firstSeen]),
    )
    assert.ok(latest.recovery[0].services.every((s) => s.status !== 'Verified'))
  })
} finally {
  metrics.close()
  await rm(dir, { force: true, recursive: true })
}
