import { mockChat } from './agent-browser-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { previewScale } from './knowledge-scale-preview.mjs'

const changes = Number(process.argv[2] ?? 2000)
assert.ok([2000, 5000, 10000].includes(changes))
const total = changes * 5 + 604
const name = 'REQ-' + String(changes).padStart(5, '0')
const server = await previewScale(changes, 5372)
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 880 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message.slice(0, 150))
  })

  const start = performance.now()
  await mockChat(page)
  await page.goto(server.resolvedUrls.local[0] + '?role=em#/knowledge')
  const points = page.locator('[data-node]')
  await expect(points).toHaveCount(180, { timeout: 10000 })
  await expect(page.locator('.kg-map-status')).toContainText('180 of ' + total + ' nodes')
  const loaded = performance.now() - start
  const timings = []
  const search = page.getByRole('searchbox')
  const draw = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  for (const view of ['Explorer', 'Graph', 'Explorer', 'Graph', 'Explorer', 'Graph']) {
    const begin = performance.now()
    await page.getByText(view, { exact: true }).first().click()
    await (view === 'Explorer' ? page.locator('.kg-row') : points).first().waitFor()
    await draw()
    timings.push([view, Math.round(performance.now() - begin), await page.locator('.kg-row').count()])
  }
  console.log('Load ms', Math.round(loaded), 'View, ms, list rows', timings)
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/scale-ring.png' })
  await page.getByText('Explorer', { exact: true }).first().click()
  const rows = page.locator('.kg-row')
  const status = page.locator('.kg-legend .end[role=status]')
  const next = page.getByRole('button', { name: 'Next results', exact: true })
  await expect(rows).toHaveCount(100)
  const first = await rows.first().textContent()
  await next.click()
  await expect(status).toContainText('101–200 of ' + total)
  assert.notEqual(await rows.first().textContent(), first)
  await page.getByRole('button', { name: 'Previous results', exact: true }).click()
  await expect(rows.first()).toHaveText(first)
  await next.click()
  const searchStart = performance.now()
  await search.fill(name)
  await expect(next).toHaveCount(0)
  await expect(rows.filter({ hasText: name }).first()).toBeVisible()
  await draw()
  console.log('Explorer search ms', Math.round(performance.now() - searchStart))
  await page.getByText('Graph', { exact: true }).first().click()
  const point = page.locator('[data-node][aria-label="' + name + '"]')
  await expect(point).toBeVisible()
  await point.hover()
  await expect(page.locator('.kg-map-status')).toContainText(name)
  const focusStart = performance.now()
  await point.click()
  await expect(
    page.locator('[data-node][aria-label="span-fixture/notifications#' + (changes + 1000) + '"]'),
  ).toBeVisible()
  await draw()
  console.log('Focus ms', Math.round(performance.now() - focusStart))
  await point.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Show in Explorer' }).click()
  await expect(page.locator('.kg-row[aria-pressed=true]')).toContainText(name)
  await expect(page.locator('.kg-row[aria-pressed=true]')).toBeInViewport()
  await expect(rows).toHaveCount(100)
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/scale-explorer.png' })
  const range = await status.textContent()
  await page.locator('.kg-row[aria-pressed=true]').press('Escape')
  await expect(page.locator('.kg-row[aria-pressed=true]')).toHaveCount(0)
  await expect(status).toHaveText(range)
  await page.getByText('Graph', { exact: true }).first().click()
  await page.keyboard.press('Control+j')
  const ask = async (question) => {
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(question)
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
  }
  const log = page.getByRole('log')
  await ask('Did ' + name + ' ship to production?')
  await expect(log).toContainText('Local retrieval preview')
  await expect(log).toContainText('Staging')
  await expect(log).toContainText('span-fixture/notifications#' + (changes + 1000))
  await ask('Did REQ-09999 ship to production?')
  await expect(log).toContainText('No matching graph evidence')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
