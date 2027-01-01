// Run after npm run build. Intercept all API calls, including the provider and chat history.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { mockChat } from './agent-browser-fixture.mjs'

const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5393, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const data = exampleData('2026-12-28')
  const issue = data.items.find((r) => r.id === 'pay-retries')
  issue.sourceId = 'ops-incident-0'
  for (const [role, preview] of [
    ['em', false],
    ['em', true],
    ['ic', false],
  ]) {
    if (role === 'ic') issue.labels = ['span-example/search#482']
    const page = await browser.newPage({
      viewport: { width: role === 'em' ? 1200 : 760, height: 820 },
      reducedMotion: 'reduce',
    })
    const sent = [],
      errors = []
    page.on('pageerror', (err) => {
      errors.push(err.message)
      console.error(err)
    })
    page.setDefaultTimeout(7000)
    await page.route('**/api/**', (r) => {
      const path = new URL(r.request().url()).pathname
      const json = path.endsWith('/infrastructure')
        ? { status: 'disabled' }
        : path.endsWith('/pull-requests')
          ? { samples: [] }
          : path.endsWith('example')
            ? { revision: 1, data }
            : []
      return r.fulfill({ json, headers: { ETag: '"1"' } })
    })
    await mockChat(page)
    const gate = Promise.withResolvers()
    await page.route('**/answers', async (r) => {
      sent.push(r.request().postDataJSON())
      if (sent.length === 1) await gate.promise
      return r.fulfill({
        contentType: 'application/x-ndjson',
        body: '{"text":"Investigation complete"}\n{"done":true}\n',
      })
    })
    await page.goto(
      server.resolvedUrls.local[0] + '?example&role=' + role + '#/tasks' + (preview ? '' : '/' + issue.id),
    )
    if (preview) {
      await page.locator('[data-record-row="pay-retries"] [data-row-title]').click()
      await expect(page.locator('dialog[data-size=corner]')).toBeVisible()
    }
    const action = page.getByRole('button', { name: 'Investigate with AI', exact: true })
    await expect(action).toBeVisible()
    if (!preview && process.env.CAPTURE)
      await page.screenshot({ path: process.env.CAPTURE + '/issue-' + role + '.png' })
    await action.press('Enter')
    await expect(page.locator('.cp-attachment')).toContainText(issue.title)
    assert.equal(sent.length, 0)
    await page.getByRole('button', { name: 'Send message' }).click()
    const log = page.getByRole('log')
    try {
      await expect(log).toContainText('Collecting evidence')
    } finally {
      gate.resolve()
    }
    await expect(log).toContainText('Investigation complete')
    await expect(log.getByRole('heading', { name: 'Evidence paths' })).toBeVisible()
    await expect(log).toContainText('span-example/')
    await log.getByRole('button', { name: 'Reinvestigate' }).click()
    await expect.poll(() => sent.length).toBe(2)
    assert.deepEqual(sent[1].history, [])
    assert.equal(sent[1].context.currentRecord.href, sent[0].context.currentRecord.href)
    await expect(log.getByRole('heading', { name: 'Evidence paths' })).toHaveCount(2)
    assert.equal(sent.length, 2)
    const { context, question, spanMcp } = sent[0]
    assert.equal(spanMcp, true)
    assert.equal(context.currentRecord.title, issue.title)
    assert.match(question, /hypothes/i)
    assert.ok(context.graphTrace.issueInvestigation.operations.length)
    assert.ok(context.graphTrace.path.some((p) => p.relation === 'addressesTask'))
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
