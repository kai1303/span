// Production UI, synthetic workspace and metrics only. No agent is launched.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 5369, strictPort: false },
})
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1300, height: 870 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const shot = async (name) => {
  if (process.env.SPAN_QA_DIR)
    await page.screenshot({ path: process.env.SPAN_QA_DIR + '/' + name + '.png', animations: 'disabled' })
}
try {
  const data = contributorExample()
  const board = {
    ...sampleFactory(Date.now()),
    runs: [],
    queue: [],
    repositories: ['/sample/workshop', '/sample/search'],
    available: [],
    version: 1,
  }
  const sessions = exampleMetrics(Date.now(), []).slice(0, 18)
  delete sessions[0].factoryProfile
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const reply = (json) => route.fulfill({ json, headers: { ETag: '"1"' } })
    if (path.endsWith('/factory/agents')) {
      assert.equal(route.request().method(), 'PUT')
      board.factoryProfiles = route.request().postDataJSON().factoryProfiles
      board.version++
      return reply(board)
    }
    if (path.endsWith('/agents'))
      return reply([{ id: 'codex', installed: true, connected: true, tools: true }])
    if (path.endsWith('/agents/codex/models'))
      return reply([
        { id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', default: true, efforts: ['medium', 'high'] },
        { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna', default: false, efforts: ['low', 'medium', 'high'] },
      ])
    if (path.endsWith('/factory/metrics')) return reply({ sessions })
    if (path.endsWith('/factory')) return reply(board)
    if (path.endsWith('/agent-chats') || path.endsWith('/skills')) return reply([])
    if (route.request().method() === 'PUT' && path.includes('/agent-chats/'))
      return route.fulfill({ status: 204 })
    if (route.request().method() !== 'GET') errors.push(path)
    return reply({ revision: 1, data })
  })
  page.setDefaultTimeout(6500)
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const choose = async (name, value) => {
    await button(name).click()
    await page.getByRole('option', { name: value, exact: true }).click()
  }
  await page.goto(server.resolvedUrls.local[0] + '?role=ic#/factory')
  await button('Agent settings').click()
  const profile = (name) => page.getByRole('tab', { name, exact: true })
  await profile('Balanced').click()
  await expect(button('Save changes')).toBeDisabled()
  await button('Make default').click()
  await expect(button('Workspace default')).toBeDisabled()
  await button('Defaults & workers').click()
  await choose(/Repository profile/, 'Quality')
  await expect(button(/Profile repository/)).toContainText('Quality')
  await choose(/Profile worker/, 'Local')
  await button('Stage models').click()
  await choose(/Coding model/, 'GPT-5.6-Luna')
  await choose(/Coding effort/, 'Medium')
  await expect(button(/Testing model/)).toContainText('Same as Coding')
  await expect(button(/Testing effort/)).toContainText('Medium')
  await choose(/Testing effort/, 'Low')
  await expect(page.getByRole('dialog')).toContainText('separate read-only')
  await choose(/Testing model/, 'Same as Coding')
  await expect(page.getByRole('dialog')).toContainText('share one turn')
  await choose(/Testing model/, 'GPT-6.3-Astra')
  await expect(page.getByRole('dialog')).toContainText('separate read-only')
  await choose(/Review model/, 'GPT-5.6-Luna')
  await expect(button(/Review effort/)).toBeVisible()
  await choose(/Review model/, 'Claude Opus')
  await expect(button(/Review effort/)).toHaveCount(0)
  await choose(/Intake model/, 'GPT-6.3-Astra')
  await choose(/Delivery model/, 'GPT-5.6-Luna')
  await button('Coding settings').click()
  await expect(page.getByRole('textbox', { name: 'Additional instructions' })).toBeVisible()
  await button('Stage models').click()
  await expect(button('Coding settings')).toBeFocused()
  await expect(button(/Delivery model/)).toContainText('GPT-5.6-Luna')
  await shot('stage-settings')
  await shot('profile-settings')
  await button('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  assert.equal(board.factoryProfiles.workspace, 'balanced')
  assert.equal(board.factoryProfiles.repositories['/sample/workshop'], 'quality')
  assert.equal(board.factoryProfiles.workers.balanced, 'local')
  const choices = board.factoryProfiles.models.balanced
  assert.equal(choices.coding.model, 'gpt-5.6-luna')
  assert.equal(choices.coding.effort, 'medium')
  assert.equal(choices.testing.model, 'gpt-6.3-astra')
  assert.equal(choices.review.model, 'opus')
  assert.equal(choices.review.provider, 'claude')
  assert.equal(choices.intake.model, 'gpt-6.3-astra')
  assert.equal(choices.delivery.model, 'gpt-5.6-luna')
  assert.ok(!board.factoryProfiles.models.quality)
  await page.reload()
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Agent settings').click()
  await expect(profile('Balanced')).toHaveAttribute('aria-selected', 'true')
  await expect(button('Workspace default')).toBeDisabled()
  await button('Defaults & workers').click()
  await expect(button(/Repository profile/)).toContainText('Quality')
  await button('Stage models').click()
  const dialog = page.getByRole('dialog')
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await expect(button(/Coding model/)).toContainText('GPT-5.6-Luna')
  await expect(button(/Testing model/)).toContainText('GPT-6.3-Astra')
  await shot('inline-mobile')
  await profile('Quality').click()
  await expect(button(/Coding model/)).toContainText('GPT-6.3-Astra')
  await expect(button('Make default')).toBeEnabled()
  await profile('Balanced').click()
  await expect(button(/Coding model/)).toContainText('GPT-5.6-Luna')
  await expect(button('Save changes')).toBeDisabled()
  await button('Cancel').click()
  await page.setViewportSize({ width: 1300, height: 870 })
  await page.locator('.sf-canvas').getByRole('button', { name: 'New task', exact: true }).click()
  await choose(/Task profile/, 'Fast')
  await expect(button(/Task profile/)).toContainText('Fast')
  await shot('profile-intake')
  await page.route('**/answers', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson',
      body: '{"text":"Profile captured."}\n{"status":"done"}\n',
    }),
  )
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Draft a workshop change.')
  const sent = page.waitForRequest('**/answers', { timeout: 8000 })
  await button('Send message').click()
  assert.equal((await sent).postDataJSON().triage.factoryProfile, 'fast')
  await expect(page.getByText('Profile captured.', { exact: true })).toBeVisible()
  await expect(button(/Task profile/)).toContainText('Fast')
  await button('Close chat').click()
  await page.locator('.sf-canvas').getByRole('button', { name: 'New task', exact: true }).click()
  await expect(button(/Task profile/)).toContainText('Balanced')
  await button('Close chat').click()
  await page.getByRole('tab', { name: 'Metrics' }).click()
  const chart = page.getByRole('region', { name: 'Factory profile comparison' })
  await expect(chart.getByRole('button')).toHaveCount(5)
  await chart.scrollIntoViewIfNeeded()
  await shot('profile-metrics')
  await choose(/Metrics profile/, 'Quality')
  await expect(chart.getByRole('button')).toHaveCount(1)
  await chart.getByRole('button', { name: /Quality/ }).click()
  await chart.getByRole('button', { name: /View .* sessions/ }).click()
  await expect(page.getByRole('heading', { name: /Quality · Factory profile/ })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await chart.scrollIntoViewIfNeeded()
  assert.ok(await chart.evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.deepEqual(errors, [])
  console.log(
    'PASS workspace and repository settings, reload, mobile, task picker and Metrics filter with drilldown',
  )
} catch (error) {
  await shot('profile-failure')
  throw error
} finally {
  await browser.close()
  await server.close()
}
