import { mockAgent } from './agent-browser-fixture.mjs'
// Isolated discovery → investigation, using local synthetic provider responses only.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

const api = 'http://127.0.0.1:5188'
const base = api + '/api/v1/workspaces/personal'
const endpoint = base + '/infrastructure'
const read = async (path = '') => (await fetch(endpoint + path)).json()
const dir = await mkdtemp(join(tmpdir(), 'span-signals-'))
const servers = []
const start = async (port, handler) => {
  const server = createServer((req, res) => {
    assert.equal(req.method, 'GET')
    const url = new URL(req.url, api)
    const data = handler(url)
    res.end(typeof data === 'string' ? data : JSON.stringify(data))
  })
  servers.push(server)
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
}
const row = (name, spec, namespace = 'shop') => ({ metadata: { name, namespace, generation: 3 }, spec })
const trace = '1234567890abcdef1234567890abcdef'
const group = (service, spanId, parentSpanId, namespace = 'shop', traceId = trace) => {
  const attr = (key, stringValue) => ({ key, value: { stringValue } })
  return {
    resource: {
      attributes: [
        attr('service.name', service),
        attr('k8s.namespace.name', namespace),
        attr('private', 'sensitive'),
        attr('k8s.pod.name', service + '-pod'),
        attr('k8s.container.name', 'server'),
      ],
    },
    scopeSpans: [
      {
        spans: [
          {
            traceId,
            spanId,
            parentSpanId,
            startTimeUnixNano: String((Date.now() - 3000) * 1e6),
            endTimeUnixNano: String((Date.now() - 1300) * 1e6),
            name: 'private',
            attributes: [
              attr('messaging.operation.type', 'send'),
              attr('messaging.destination.name', 'events'),
              attr('db.system.name', 'redis'),
              attr('server.address', 'order-cache'),
              attr('db.statement', 'private'),
            ],
            status: { code: service === 'ledger' ? 'STATUS_CODE_ERROR' : 1 },
          },
        ],
      },
    ],
  }
}
const groups = () => [
  group('checkout', 'a', ''),
  group('ledger', 'b', 'a'),
  group('other', 'c', 'a', 'sandbox'),
  group('other', 'd', 'a', 'shop', 'different'),
]
const service = (name) => row(name, { selector: { app: name } })
const provider = {
  services: [service('checkout'), service('ledger'), service('other')],
  'deployments.apps': [],
  'ingresses.networking.k8s.io': [
    {
      status: { loadBalancer: { ingress: [{ hostname: 'ingress.example.test' }] } },
      ...row('edge', { rules: [{ http: { paths: [{ backend: { service: { name: 'checkout' } } }] } }] }),
    },
    row('private', { defaultBackend: { service: { name: 'ledger' } } }, 'elsewhere'),
  ],
  'endpointslices.discovery.k8s.io': [
    {
      metadata: { namespace: 'shop', labels: { 'kubernetes.io/service-name': 'checkout' } },
      endpoints: [{ conditions: { ready: false } }],
    },
  ],
  'httproutes.gateway.networking.k8s.io': [
    {
      ...row('pay-route', {
        rules: [{ backendRefs: [{ name: 'checkout' }, { name: 'other', namespace: 'private' }] }],
      }),
      status: {
        parents: [{ conditions: [{ type: 'ResolvedRefs', status: 'False', observedGeneration: 3 }] }],
      },
    },
  ],
}
const stub = async (name, commands) =>
  writeFile(join(dir, name), '#!/bin/sh\ncase "$*" in\n' + commands + '\n*) exit 1;;\nesac\n', {
    mode: 0o700,
  })
const awsArn = 'arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/front/abcdefabcdef1234'
try {
  await stub(
    'kubectl',
    Object.entries(provider)
      .map(
        ([kind, items]) =>
          `"--context fixture --namespace shop --request-timeout=8s get ${kind} --ignore-not-found -o json") echo '${JSON.stringify({ items })}';;`,
      )
      .join('\n'),
  )
  await stub(
    'aws',
    `
"--profile demo --region us-east-1 --output json --query Account sts get-caller-identity") echo '"123456789012"';;
*"rds describe-db-instances --db-instance-identifier payments") echo '["storage-full","vpc-12345678"]';;
*"eks describe-cluster --name demo") echo '["ACTIVE",[]]';;
*"elbv2 describe-target-health --target-group-arn ${awsArn}") echo '["healthy","unhealthy"]';;`,
  )
  delete process.env.SPAN_INFRA_CONFIG
  process.env.PATH = dir + ':' + process.env.PATH
  await start(9428, (u) => {
    assert.equal(u.pathname, '/select/logsql/query')
    assert.match(u.searchParams.get('query'), /namespace:="shop".*stats by \(service, error_type\)/)
    return '{"service":"ledger","errors":"7","error_type":"enospc","ignored":"private"}\n{"service":"unknown","errors":"3"}\n'
  })
  await start(3200, (u) => {
    if (u.pathname === '/api/search') {
      assert.match(u.searchParams.get('q'), /k8s.namespace.name = "shop"/)
      return { traces: [{ traceID: trace }] }
    }
    assert.equal(u.pathname, '/api/traces/' + trace)
    return { batches: groups() }
  })
  await start(16686, (u) => {
    assert.equal(u.pathname, '/api/v3/traces')
    assert.equal(u.searchParams.get('query.serviceName'), 'checkout')
    return { result: { resourceSpans: groups() } }
  })
  await start(3100, (u) => {
    assert.equal(u.pathname, '/loki/api/v1/query')
    assert.match(u.searchParams.get('query'), /namespace="shop"/)
    return {
      status: 'success',
      data: {
        resultType: 'vector',
        result: [{ metric: { service: 'ledger', error_type: 'sensitive' }, value: [0, '9'] }],
      },
    }
  })
  await isolatedWorkspace(async () => {
    const seed = await fetch(base + '/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"0"' },
      body: JSON.stringify({ id: 'guide', title: 'Preparation', body: 'Demo' }),
    })
    assert.equal(seed.status, 201)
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
    const page = await browser.newPage({ viewport: { width: 1130, height: 995 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(5000)
    const site = server.resolvedUrls.local[0] + '?role=em#/'
    const shot = async (locator, file) => {
      if (process.env.CAPTURE) await locator.screenshot({ path: join(process.env.CAPTURE, file + '.png') })
    }
    try {
      await mockAgent(page)
      await page.goto(site + 'integrations')
      const click = (role, name) => page.getByRole(role, { name, exact: true }).click()
      await click('button', 'Connect infrastructure')
      const modal = page.getByRole('dialog')
      const field = (name) => modal.getByLabel(name, { exact: true })
      const select = async (name, value) => {
        await click('button', name + ', Off')
        await click('option', value)
      }
      await field('Kubernetes context').fill('fixture')
      await field('Namespace').fill('shop')
      await click('tab', 'Telemetry')
      await select('Log source', 'VictoriaLogs')
      await field('VictoriaLogs URL').fill('http://127.0.0.1:9428')
      await select('Trace source', 'Tempo')
      await field('Tempo URL').fill('http://127.0.0.1:3200')
      await field('Ingress and ready endpoints').check()
      await field('Gateway API HTTPRoutes').check()
      await shot(modal, 'telemetry')
      await click('tab', 'AWS')
      await field('Check AWS resource health').check()
      await field('Profile').fill('demo')
      await field('Region').fill('us-east-1')
      await field('Account ID').fill('123456789012')
      await field('Kubernetes Service').fill('ledger')
      await field('DB identifier').fill('payments')
      await shot(modal, 'aws-setup')
      await click('button', 'Enable discovery')
      await expect(modal).toContainText('3 services · 1 dependency')
      const data = await read()
      assert.deepEqual(data.missing, [])
      assert.ok(
        data.discoveries.some(
          (r) =>
            r.source === 'Tempo' &&
            r.discovery.pod === 'ledger-pod' &&
            r.discovery.cache === 'order-cache' &&
            r.discovery.publishes.includes('events'),
        ),
      )
      assert.ok(data.observations.some((r) => r.discovery?.vpc === 'vpc-12345678'))
      assert.ok(data.observations.some((r) => r.discovery?.balancers?.includes('ingress.example.test')))
      assert.doesNotMatch(JSON.stringify(data), /private|sensitive|123456789012|abcdef/)
      assert.equal(data.observations.filter((o) => o.kind === 'dependsOn').length, 1)
      const id = (name) => data.services.find((s) => s.name === name).id
      const checkout = id('checkout')
      const ledger = id('ledger')
      assert.ok(
        data.observations.some((o) => o.service === checkout && o.to === ledger && o.source === 'Tempo'),
      )
      assert.equal(data.observations.filter((o) => o.unhealthy && o.kind === 'route').length, 2)
      await click('tab', 'Telemetry')
      await expect(modal.getByRole('button', { name: 'Pause' })).toBeEnabled()
      await shot(modal, 'telemetry-active')
      await page.setViewportSize({ width: 390, height: 844 })
      await expect.poll(() => modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 1130, height: 1120 })
      const guide = await fetch(base + '/documents/guide', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '"' + data.revision + '"' },
        body: JSON.stringify({
          id: 'guide',
          title: 'Runbook: Storage pressure',
          body:
            'Service: ' +
            ledger +
            '\nEnvironment: Production\n## Symptoms\nStorage full\n## Diagnostics\nCheck free storage and the recent growth rate.\n## Recovery\nRequest approval for a storage increase from the database owner.\n## Verification\nConfirm available capacity and successful writes.',
        }),
      })
      assert.equal(guide.status, 200, await guide.text())
      await page.goto(site + 'incidents')
      await page.reload()
      await expect(page.getByRole('region', { name: 'Infrastructure alerts' })).toContainText('Check ledger')
      await page.goto(site + 'services/' + checkout + '?tab=dependencies')
      const panel = page.getByRole('region', { name: 'Infrastructure investigation' })
      for (const text of [
        'Investigate first · ledger',
        'checkout → ledger',
        'Checks for ledger',
        'storage headroom',
        'Routes to check',
        '7 error logs in the last 5 minutes · storage full',
        '1 failed',
        'DB instance storage-full',
        'No ready endpoints',
        'HTTPRoute rejected',
        'Potential blast radius · 1',
        'Request approval for a storage increase',
      ])
        await expect(panel).toContainText(text)
      await shot(panel, 'investigation-sources')
      await click('button', 'Agent')
      await click('button', 'Investigate infrastructure')
      await click('button', 'Send message')
      await expect(page.getByRole('log')).toContainText('DB instance storage-full')
      assert.deepEqual(errors, [])
    } catch (e) {
      console.log(
        'Errors',
        errors,
        'Modal',
        await page
          .getByRole('dialog')
          .innerText({ timeout: 500 })
          .catch(() => ''),
        await read(),
      )
      await shot(page, 'sources-failure')
      throw e
    } finally {
      await browser.close()
      await server.close()
    }
    const change = async (sources, expected = 200) => {
      const res = await fetch(endpoint + '/setup')
      const { version, setup } = await res.json()
      const saved = await fetch(endpoint + '/setup', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'If-Match': res.headers.get('etag'),
          'X-Connection-Version': String(version),
        },
        body: JSON.stringify({ ...setup, investigation: sources }),
      })
      assert.equal(saved.status, expected, await saved.text())
      if (expected === 200) await expect.poll(async () => (await read()).status).toBe('ready')
    }
    const sources = (await read('/setup')).setup.investigation
    sources.logs = { provider: 'Loki', url: 'http://127.0.0.1:3100' }
    sources.traces = { provider: 'Jaeger', url: 'http://127.0.0.1:16686', entryService: 'checkout' }
    sources.aws.resources.push(
      { kind: 'EKS', service: 'checkout', name: 'demo' },
      { kind: 'ELB', service: 'checkout', name: awsArn },
    )
    await change(sources)
    const alt = await read()
    assert.deepEqual(alt.missing, [])
    assert.doesNotMatch(JSON.stringify(alt), /sensitive|private/)
    assert.ok(alt.observations.some((o) => o.source === 'Loki' && o.text.includes('9 error logs')))
    assert.ok(alt.observations.some((o) => o.source === 'Jaeger' && o.kind === 'dependsOn'))
    assert.ok(alt.observations.some((o) => o.name === 'EKS · demo' && !o.unhealthy))
    assert.ok(alt.observations.some((o) => o.name === 'ELB · front' && o.unhealthy))
    await change({ ...sources, logs: { ...sources.logs, url: 'http://127.0.0.1:5187' } }, 422)
    await change(
      { ...sources, traces: { ...sources.traces, url: 'http://user:password@127.0.0.1:16686' } },
      422,
    )
    await change({ ...sources, aws: { ...sources.aws, profile: '--debug' } }, 422)
    sources.aws.account = '000000000000'
    sources.aws.resources = sources.aws.resources.slice(0, 1)
    await change(sources)
    const incomplete = await read()
    assert.deepEqual(incomplete.missing, ['AWS'])
    assert.ok(!incomplete.observations.some((o) => o.source === 'AWS'))
    assert.ok(incomplete.observations.some((o) => o.source === 'Loki'))
    console.log(
      'Verified both logs and trace providers, Ingress, Gateway, AWS, incident evidence and connection boundaries.',
    )
  })
} finally {
  for (const s of servers) s.close()
  await rm(dir, { force: true, recursive: true })
}
