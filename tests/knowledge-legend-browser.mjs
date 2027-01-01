import { exampleData } from '../src/domains/workspace/sample.ts'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5376, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 709, height: 854 } })
  const data = exampleData('2026-12-26')
  await page.route('**/api/**', (r) => r.fulfill({ json: { revision: 1, data }, headers: { ETag: '"1"' } }))
  await page.goto(server.resolvedUrls.local[0] + '?example&role=em#/knowledge')
  page.setDefaultTimeout(4500)
  const filters = page.getByRole('button', { name: /Search filters/ })
  const related = page.getByRole('switch', { name: 'Include related results' })
  const state = page.locator('.kg-map-status')
  const measure = () =>
    page.evaluate(() =>
      ['.kg-map-status', '.kg-content', '.kg-main', '.ds-radial-canvas'].map((selector) => {
        const { y, height } = document.querySelector(selector).getBoundingClientRect()
        return { y, height }
      }),
    )

  const point = page.locator('[data-node][aria-label="Capture logging"]')
  await expect(point).toBeVisible()
  await expect(page.locator('.ds-radial-sector')).toHaveCount(11)
  await expect(page.locator('.ds-radial-hub-name')).toHaveText([
    'Strategy',
    'Product',
    'Delivery',
    /^Arch(itecture)?$/,
    'Code',
    'QA',
    'CI/CD',
    /^Infra(structure)?$/,
    'Operations',
    'People',
    /^Comm(s|unication)$/,
  ])
  await expect(related).toHaveCount(0)
  const all = page.getByRole('button', { name: 'Filter domain, All domains' })
  await expect(all).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Trace connections' })).toHaveCount(0)
  await page.setViewportSize({ width: 732, height: 854 })
  await expect(filters).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Search knowledge' })
  const graphTab = page.getByRole('tab', { name: 'Graph', exact: true })
  const graphPanel = page.getByRole('tabpanel', { name: 'Graph', exact: true })
  await expect(graphTab).toHaveAttribute('aria-controls', await graphPanel.getAttribute('id'))
  const pane = page.locator('main.pane')
  const paneColor = await page.locator('.dm.app').evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(pane).toHaveCSS('background-color', paneColor)
  await expect(pane).toHaveCSS('border-top-style', 'solid')
  await expect(pane).not.toHaveCSS('border-top-color', paneColor)
  await expect(page.locator('.kg-page')).toHaveCSS('background-color', paneColor)
  await expect(graphPanel.locator('.ds-radial')).toHaveCSS('background-color', paneColor)
  // The Knowledge tabs and their toolbar occupy consecutive rows.
  const tabBox = await graphTab.boundingBox()
  const searchBox = await search.boundingBox()
  const gap = searchBox.y - tabBox.y - tabBox.height
  assert.ok(gap >= 0 && gap <= 16, 'Search follows the tabs without overlap or a blank row')
  await expect(page.locator('.kg-legend')).toHaveCount(0)
  await expect(state).toContainText(/nodes · \d+ links/)
  // Finish the map's entrance motion before comparing hover geometry.
  await expect
    .poll(async () => {
      const [, , main, canvas] = await measure()
      return canvas.y - main.y
    })
    .toBe(0)
  const before = await measure()
  await point.hover()
  await expect(state).toContainText('Capture logging')
  assert.deepEqual(await measure(), before)
  await page.mouse.move(2, 2)
  await expect(state).toContainText(/nodes · \d+ links/)
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + '/knowledge-footer.png', animations: 'disabled' })
  await filters.click()
  await expect(all).toBeVisible()
  await expect(related).not.toBeChecked()
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + '/domain-filters.png', animations: 'disabled' })
  await all.click()
  await expect(page.getByRole('option')).toHaveCount(12)
  await expect(page.getByRole('option', { name: 'Architecture', exact: true })).toBeVisible()
  await page.getByRole('option', { name: 'Code', exact: true }).click()
  await expect(point).toHaveCount(0)
  await related.click()
  await expect(related).toBeChecked()
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/knowledge-filters.png' })
  await page.keyboard.press('Escape')
  await expect(filters).toBeFocused()
  await expect(filters).toHaveAccessibleName(/Related results on/)
  await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
  await filters.click()
  await expect(related).toBeChecked()
  await page.getByRole('button', { name: 'Filter domain, Code' }).click()
  await page.getByRole('option', { name: 'All domains' }).click()
  await expect(related).toBeChecked()
  await related.click()
  await search.click()
  await expect(related).toHaveCount(0)
  await expect(page.getByRole('tabpanel', { name: 'Explorer', exact: true })).toBeVisible()
  for (const width of [320, 390, 620, 709, 732, 1680]) {
    await page.setViewportSize({ width, height: 854 })
    await expect(filters).toBeInViewport({ ratio: 1 })
    assert.ok(await page.locator('.kg-tools').evaluate((el) => el.scrollWidth <= el.clientWidth))
    const tabs = await page.locator('.kg-page > .vx-tabs').boundingBox()
    for (const element of [page.locator('.kg-search .ds-search'), page.locator('.kg-row').first()]) {
      const box = await element.boundingBox()
      assert.equal(box.x, tabs.x, 'Left edge at ' + width)
      assert.equal(box.width, tabs.width, 'Content width at ' + width)
    }
  }
  await graphTab.click()
  if (process.env.CAPTURE) {
    await page.setViewportSize({ width: 390, height: 854 })
    await expect(state).toContainText('nodes')
    await page.screenshot({
      path: process.env.CAPTURE + '/knowledge-footer-mobile.png',
      animations: 'disabled',
    })
  }
  await page.setViewportSize({ width: 709, height: 854 })
  await point.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Trace path from here' }).click()
  await expect(page.locator('.kt-info').first()).toHaveText('All groups')
  await page.getByRole('button', { name: 'Destination' }).focus()
  await page.mouse.move(2, 2)
  await expect(state).toContainText('nodes')
  // Wait for the Trace panel opening transition before measuring hover.
  await expect
    .poll(async () => {
      const [, content, main, canvas] = await measure()
      return Math.abs(main.y - content.y) + Math.abs(canvas.y - main.y)
    })
    .toBe(0)
  const initial = await measure()
  const node = page.locator('[data-node][aria-label="span-example/payments#101"]')
  await node.hover({ timeout: 4000 })
  await expect(state).toContainText('span-example/payments#101')
  const hovered = await measure()
  console.log({ initial, hovered })
  assert.deepEqual(hovered, initial)
  await page.mouse.move(2, 2)
  await expect(state).toContainText('nodes')
  assert.deepEqual(await measure(), initial)
  await page.getByRole('button', { name: 'Close trace' }).click()
  const checkExampleReview = async (href) => {
    await page.getByRole('tab', { name: 'Review', exact: true }).click()
    const panel = page.getByRole('tabpanel', { name: 'Review', exact: true })
    await expect(panel.getByRole('heading', { name: 'No links to review' })).toBeVisible()
    await expect(panel.locator('.kg-review, .pane')).toHaveCount(0)
    const link = panel.getByRole('link', { name: 'Open personal workspace' })
    await expect(link).toHaveAttribute('href', href)
    await expect(link).toBeInViewport({ ratio: 1 })
  }
  await checkExampleReview('/#/knowledge?view=review')
  await graphTab.click()
  await search.fill('private candidate')
  const candidates = data.items.filter((r) => r.kind === 'candidate')
  assert.ok(candidates.length > 0)
  await expect(page.locator('[data-node][aria-label^="Private candidate"]')).toHaveCount(candidates.length)
  await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
  await expect(page.locator('.kg-row')).toHaveCount(candidates.length)
  await page.locator('.kg-row').first().click()
  const detail = page.getByLabel('Knowledge details')
  await expect(detail.getByRole('button', { name: 'Ask agent' })).toHaveCount(0)
  for (const row of candidates) await expect(page.locator('.kg-page')).not.toContainText(row.title)
  await detail.getByRole('button', { name: 'Open record' }).click()
  await expect(page).toHaveURL(/#\/hiring\//)
  // A role switch reloads the document. Compare the exact same input records.
  await page.goto(server.resolvedUrls.local[0] + '?example&role=ic#/knowledge')
  await expect(
    page
      .locator('.ds-radial-sector')
      .filter({ has: page.getByRole('button', { name: 'Focus Operations', exact: true }) })
      .getByRole('button', { name: 'Focus Services', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Focus Meetings', exact: true })).toBeVisible()
  await checkExampleReview('/?role=ic#/knowledge?view=review')
  await page.getByRole('tab', { name: 'Ontology' }).click()
  await expect(page.locator('.ko-title')).toContainText('69 entity types · 82 relationships')
} finally {
  await browser.close()
  await server.close()
}
