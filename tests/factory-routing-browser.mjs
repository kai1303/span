// Exercise the real approval UI against a synthetic revisioned board. No live write.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(6500)
  const board = { ...sampleFactory(Date.now()), runs: [], version: 5 }
  const data = contributorExample()
  const sessions = exampleMetrics(Date.now(), []).map((row) => ({ ...row, repository: 'b0b0b0b0b0b0b0b0' }))
  const writes = []
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const reply = (json, status = 200) => route.fulfill({ status, json, headers: { ETag: '"4"' } })
    if (path.endsWith('/factory/agents')) {
      writes.push({
        method: req.method(),
        version: req.headers()['x-factory-version'],
        tag: req.headers()['if-match'],
        body: req.postDataJSON(),
      })
      if (writes.length === 1) return reply({ title: 'Factory changed. Refresh before retrying.' }, 412)
      const { action, rules } = req.postDataJSON().routingApproval
      board.factoryProfiles.routing =
        action === 'apply' ? rules.map((r) => ({ ...r, rolloutId: 'saved-fast' })) : []
      if (action === 'apply') {
        const { rolloutId, share, route } = board.factoryProfiles.routing[0]
        for (const row of sessions) {
          if (row.factoryProfile?.name === 'fast' && row.check === 'auto' && row.specKit)
            row.factoryProfile.assignments = { intake: { rolloutId, share, route, selected: false } }
        }
      }
      board.version++
      return reply(board)
    }
    if (req.method() !== 'GET') errors.push(path)
    if (path.endsWith('/factory/metrics')) return reply({ sessions, version: board.version })
    if (path.endsWith('/factory')) return reply(board)
    return reply(path.endsWith('/agent-chats') || path.includes('/agents') ? [] : { revision: 4, data })
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const models = () => page.getByRole('tab', { name: 'Models', exact: true }).click()
  await page.goto(server.resolvedUrls.local[0] + '?role=ic#/factory?view=metrics&days=90')
  await models()
  await button('Apply recommendations').click()
  await button('Cancel').click()
  assert.equal(writes.length, 0)
  await button('Apply recommendations').click()
  await button('Approve & apply').click()
  await expect(page.getByRole('dialog')).toContainText('Factory changed')
  await button('Cancel').click()
  await button('Apply recommendations').click()
  await button('Approve & apply').click()
  const card = page.locator('.fm-approval')
  await expect(card).toContainText('Routing approved for new tasks.')
  assert.deepEqual(writes[1], {
    method: 'PUT',
    version: '5',
    tag: '"4"',
    body: {
      routingApproval: {
        action: 'apply',
        rules: [
          {
            role: 'intake',
            repository: 'b0b0b0b0b0b0b0b0',
            profile: 'fast',
            check: 'auto',
            specKit: true,
            share: 25,
            route: {
              from: { model: 'gpt-6.3-astra', effort: 'high' },
              to: { model: 'gpt-6.3-astra', effort: 'medium' },
            },
          },
        ],
      },
    },
  })
  await page.reload()
  await models()
  await expect(card).toContainText('Approved routes')
  await page.getByRole('button', { name: /^Intake · Fast/ }).click()
  await button('Roll back').click()
  assert.equal(writes.length, 2)
  await button('Confirm rollback').click()
  await expect(card).toContainText('Route removed for new tasks.')
  assert.equal(writes[2].version, '6')
  assert.equal(writes[2].body.routingApproval.action, 'remove')
  assert.deepEqual(writes[2].body.routingApproval.rules, [
    { ...writes[1].body.routingApproval.rules[0], rolloutId: 'saved-fast' },
  ])
  await expect(page.getByRole('button', { name: /^Intake · Fast/ })).toContainText('Ended')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
