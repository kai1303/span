import { mockChat } from './agent-browser-fixture.mjs'
// After npm run build. LIVE_CODEX=1 exercises the agent on synthetic data in a temporary workspace.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { paymentDrill } from '../src/domains/operations/sampleInfrastructure.ts'

const live = process.env.LIVE_CODEX === '1'
const questions = [
  [
    'Investigate this incident using the highlighted graph. What is the likely root cause, and what evidence supports it? Trace both branches of the blast radius by service name. Separate observed symptoms from possible exposure. Recommend recovery actions, approval and verification from the linked runbook. Do not execute changes.',
    ['affects', 'usesCloudResource', ...Array(5).fill('dependsOn')],
    ['Ledger', 'Payment gateway', 'Event stream', 'Checkout API', 'Search index', 'Notifications', 'Finance'],
    'cascade',
  ],
  [
    'Reassess this incident using only the current graph. Is there still evidence of a failed upstream resource? What do the latest samples show, and should we recommend closure? List each unverified service from recovery history by name. Do not execute changes.',
    ['affects', 'dependsOn'],
    ['100', 'writes', 'authorizations', 'Event stream', 'Notifications', 'Checkout API', 'Search index'],
    'stabilized',
  ],
  [
    'Can we close this incident? Give the recovery decision, verified count and name all services checked since onset. Leave closure to a human.',
    ['affects', 'dependsOn'],
    ['Ledger', 'Payment gateway', 'Event stream', 'Notifications', 'Search index', 'Checkout API', 'review'],
    'verified',
  ],
  [
    'Which services publish to and consume from payment-captured? Cite the tracing system in the source field for each link.',
    ['publishesTo', 'consumesFrom', 'consumesFrom'],
    ['Payment gateway', 'Ledger', 'Notifications', 'Tempo', 'Jaeger'],
  ],
  [
    'Which node hosts payments-prod-2? Name the infrastructure source that reports this link.',
    ['scheduledOn'],
    ['worker-east-4', 'Kubernetes'],
  ],
  ['Which on-call rotation covers Payment gateway?', ['rotationCoverage'], ['commerce-primary']],
  [
    'What was the root cause of Authorization timeouts? Which postmortem reviewed it?',
    ['incidentCause', 'reviewsIncident'],
    ['provider-pool-exhaustion', 'authorization-review'],
  ],
  [
    'What is the path between payments.edge.example.test and Payment gateway? Include the route name and source.',
    ['dnsTarget', 'forwardsTraffic', 'routesTo'],
    ['payments-api', 'Ingress', 'Payment gateway'],
  ],
]
async function run() {
  const server = await preview({
    configFile: false,
    preview: {
      host: '127.0.0.1',
      port: 5381,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5188',
          changeOrigin: true,
          headers: { Origin: 'http://127.0.0.1:5188' },
        },
      },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    const data = exampleData()
    const now = new Date()
    now.setHours(9, 40, 0, 0)
    data.items.push(...paymentDrill(now.getTime()))
    const page = await browser.newPage({ viewport: { width: 1450, height: 1040 }, reducedMotion: 'reduce' })
    const errors = [],
      requests = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem('workspace.default-agent.v1', 'codex'))
    const replies = []
    await page.route('**/api/**', async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname
      if (path.endsWith('/answers')) {
        const input = req.postDataJSON()
        requests.push(input)
        if (live) {
          if (input.agent !== 'codex' || input.toolFiles) return route.abort()
          // Test only the retrieved graph. No extra tools or MCP lookups.
          const { spanMcp, ...body } = input
          const response = await route.fetch({ postData: body, timeout: 95000 })
          replies.push(await response.text())
          return route.fulfill({ response })
        }
        return route.fulfill({
          contentType: 'application/x-ndjson',
          body: '{"text":"Checked."}\n{"done":true}\n',
        })
      }
      if (req.method() !== 'GET') return route.abort()
      return route.fulfill({
        json: path.endsWith('/example') ? { revision: 1, data } : [],
        headers: { ETag: '"1"' },
      })
    })
    await mockChat(page)
    const selected = process.argv[2] ? questions.filter(([q]) => q.includes(process.argv[2])) : questions
    assert.ok(selected.length, 'No matching questions')
    for (const [i, [question, relations, words, phase]] of selected.entries()) {
      await page.goto(
        server.resolvedUrls.local[0] +
          '?example&role=em&infra=' +
          (phase ?? 'expanded') +
          '#/knowledge?domain=Infrastructure&environment=Production' +
          (phase ? '&incident=ops-demo-payment-timeouts' : ''),
      )
      if (i && !phase) await page.reload()
      await expect(page.locator('[data-node]').first()).toBeVisible()
      await expect(page.locator('.kg-map-status')).toContainText(phase ? /(?:17\d|18\d) nodes/ : /17\d nodes/)
      if (phase) {
        await expect(page.locator('.kg-incident')).toContainText('Payment authorizations timing out')
        await page.getByRole('button', { name: /^Incident impact,/ }).click()
        const checks = page.getByRole('region', { name: 'Recovery checks' })
        await expect(checks).toContainText(phase === 'verified' ? 'Ready for closure review' : 'Hold closure')
        await expect(checks).toContainText(
          { cascade: 0, stabilized: 2, verified: 6 }[phase] + ' of 6 verified',
        )
        await expect(checks).toContainText('Search index')
        await page.keyboard.press('Escape')
        if (process.env.CAPTURE)
          await page.screenshot({ path: process.env.CAPTURE + '/' + phase + '-ring.png' })
      }
      if (!(await page.getByRole('textbox', { name: 'Message', exact: true }).isVisible()))
        await page.keyboard.press('Control+j')
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill(question)
      const response = page.waitForResponse((r) => r.url().endsWith('/answers'), { timeout: 95000 })
      await page.getByRole('button', { name: 'Send message', exact: true }).click()
      await expect.poll(() => requests.length).toBe(i + 1)
      const { graphTrace } = requests[i].context
      console.log(
        question,
        graphTrace?.path?.map((s) => [s.from.title, s.relation, s.to.title, s.source]),
      )
      assert.deepEqual(graphTrace?.path?.map((s) => s.relation).sort(), [...relations].sort())
      assert.equal(graphTrace.example, true)
      if (phase) {
        const incident = graphTrace.incident
        console.log('Snapshot', phase, JSON.stringify(incident))
        assert.equal(incident.recovery.total, 6)
        assert.equal(incident.recovery.verified, { cascade: 0, stabilized: 2, verified: 6 }[phase])
        assert.equal(incident.recovery.decision, phase === 'verified' ? 'Ready for review' : 'Hold closure')
        assert.doesNotMatch(JSON.stringify(requests[i].context), /Runner pool saturation/)
        if (phase === 'cascade') {
          assert.equal(incident.downstreamCount, 5)
          assert.equal(incident.cause.status, 'Suspected only')
          assert.equal(incident.cause.onCall, 'finance-primary')
          assert.equal(incident.runbook.href, '#/documents/ops-demo-ledger-capacity')
          assert.deepEqual(
            incident.downstream.filter((d) => !d.symptoms.length).map((d) => d.service),
            ['Notifications'],
          )
        } else {
          assert.equal(incident.cause, 'No cause established')
          assert.equal(incident.runbook, undefined)
          assert.equal(incident.active, true)
          assert.equal(incident.partial, false)
          assert.ok(incident.upstreamSamples.some((s) => s.observation === '100 sampled writes · 0 failed'))
          assert.ok(
            incident.upstreamSamples.some((s) => s.observation === '100 sampled authorizations · 0 failed'),
          )
          assert.doesNotMatch(JSON.stringify(incident), /storage-full/)
        }
      }
      const log = page.getByRole('log')
      if (live) {
        const result = await response
        const frames = replies[i]
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
        const answer = frames.map((f) => f.text ?? f.error ?? f.title ?? '').join('')
        console.log(answer)
        assert.ok(result.ok() && frames.at(-1).done, answer)
        if (phase && process.env.CAPTURE) {
          await page.screenshot({ path: process.env.CAPTURE + '/' + phase + '-chat.png' })
        }
        for (const word of words) assert.ok(answer.toLowerCase().includes(word.toLowerCase()), word)
        await expect(log).toContainText(words[0])
        if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/agent-' + i + '.png' })
      } else {
        await response
        await expect(log).toContainText('Checked.')
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
}
if (live) await isolatedWorkspace(run)
else await run()
