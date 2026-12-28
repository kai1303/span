import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const api = 'http://127.0.0.1:5188'
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5297,
      strictPort: true,
      proxy: { '/api': { target: api, changeOrigin: true, headers: { Origin: api } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 810 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  page.setDefaultTimeout(4000)
  const key = (k) => page.keyboard.press(k)
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const site = 'http://127.0.0.1:5297/'
  const shot = async (name) => {
    if (process.env.SPAN_QA_DIR)
      await page.screenshot({
        path: process.env.SPAN_QA_DIR + '/search-' + name + '.png',
        animations: 'disabled',
      })
  }
  try {
    await page.goto(site + '?example&role=em#/home')
    await expect(button('Search')).toBeVisible()
    await key('/')
    const input = page.getByRole('searchbox', { name: 'Search workspace' })
    const rows = page.locator('.ws-row')
    await expect(input).toBeFocused()
    const requests = []
    const record = (req) => {
      if (req.url().includes('/api/')) requests.push(req.url())
    }
    page.on('request', record)
    await input.fill('paymnt')
    await expect(rows.filter({ hasText: 'Payment migration' }).first()).toBeVisible()
    await input.fill('payment')
    await expect(rows.first()).toContainText(/payment/i)
    await shot('results')
    await button(/^Sort results/).click()
    await page.getByRole('option', { name: 'Last updated' }).click()
    await expect(button('Sort results, Last updated')).toBeVisible()
    await input.fill('review @ma')
    await expect(page.getByRole('option', { name: /Maya Chen/ })).toBeVisible()
    await shot('mention')
    await key('Enter')
    await expect(input).toHaveValue('review')
    await expect(rows.filter({ hasText: 'Lead a production readiness review' })).toHaveCount(1)
    await button('Remove Person filter Maya Chen').click()
    await button('Filter results').click()
    await button(/^Project, All/).click()
    await page.getByRole('option', { name: 'Payment migration' }).click()
    await key('Escape')
    await page.getByRole('tab', { name: /^Tasks/ }).click()
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Review API proposal')
    await input.fill('taskreview')
    await key('ArrowDown')
    await expect(rows.locator('[data-row-title]')).toBeFocused()
    page.off('request', record)
    assert(requests.length > 0)
    assert(requests.every((url) => new URL(url).pathname === '/api/v1/workspaces/example/search'))
    const engine = page.locator('.ws-search')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows).toHaveCount(1)
    await key('Space')
    await expect(rows).toHaveAttribute('data-previewed', 'true')
    await key('Escape')
    await expect(rows).not.toHaveAttribute('data-previewed', 'true')
    await key('Enter')
    await expect(page).toHaveURL(/#\/tasks\/review$/)
    await page.goBack()
    await expect(input).toHaveValue('taskreview')
    await expect(button('Remove Project filter Payment migration')).toBeVisible()
    await input.fill('zzzznomatches')
    await button('Clear search and filters').click()
    await expect(button('taskreview')).toBeVisible()
    await key('Escape')
    await key('o')
    await key('i')
    const quick = page.getByRole('combobox', { name: 'Open task' })
    await expect(quick).toBeFocused()
    await expect(page.getByRole('option').first()).toContainText('Review API proposal')
    await quick.fill('taskreview')
    await expect(page.getByRole('option')).toHaveCount(1)
    await key('Escape')
    await page.locator('nav [href="#/tasks"]').click()
    const local = page.getByRole('searchbox', { name: 'Search this list' })
    await expect(local).toBeVisible()
    for (const name of ['Board', 'Timeline', 'List']) {
      await page.getByRole('tab', { name, exact: true }).click()
      await key('Control+f')
      await expect(local).toBeFocused()
      await local.fill('Review API proposal')
      await expect(
        page
          .getByRole('tabpanel', { name })
          .getByRole('button', { name: /Review API proposal/ })
          .first(),
      ).toBeVisible()
      await key('Escape')
      await expect(local).toHaveValue('')
    }
    await key('Control+f')
    await expect(local).toBeFocused()
    await local.fill('review/api')
    await expect(page).toHaveURL(/#\/tasks$/)
    await key('Escape')
    await expect(local).toHaveValue('')
    await key('Control+k')
    await page.getByRole('combobox', { name: 'Command menu' }).fill('Search workspace')
    await key('Enter')
    await expect(input).toBeFocused()
    await shot('recent')
    if (process.env.SPAN_TEST_EMBEDDINGS) {
      const toggle = page.getByRole('switch', { name: 'Include related results' })
      await toggle.click()
      const reply = page.waitForResponse(
        (r) =>
          r.url().endsWith('/example/search') && r.status() === 200 && r.request().postDataJSON().related,
        { timeout: 30000 },
      )
      await input.fill('credit transaction failure')
      const result = await (await reply).json()
      assert(result.related && result.hits.length > 0)
      await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
      await expect(rows.first()).toBeVisible()
      await shot('related')
      await toggle.click()
      await input.fill('')
    }
    await key('Control+k')
    await page.getByRole('combobox', { name: 'Command menu' }).fill('Open task')
    await key('Enter')
    await expect(quick).toHaveValue('')
    await key('Escape')
    await page.locator('nav [href="#/inbox"]').click()
    await expect(button('Search notifications')).toBeVisible()
    await key('/')
    await expect(input).toBeFocused()
    await page.locator('nav [href="#/tasks"]').click()
    await button('Search').click()
    await expect(input).toBeFocused()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(site + '?example&role=ic#/search')
    await input.fill('export')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows.first()).toContainText(/export/i)
    await shot('mobile')
    await page.route('**/ic-example/search', (route) => route.abort())
    await input.fill('benchmark')
    await expect(engine).toHaveAttribute('data-engine', 'fallback')
    await expect(rows.filter({ hasText: 'Benchmark the new index' })).toHaveCount(1)
    await page.unroute('**/ic-example/search')
    assert(await page.locator('.ws-found').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await input.fill('')
    await expect(button('taskreview')).toHaveCount(0)
    await page.goto(site + '?role=ic#/search')
    await expect(page.getByText('No records to search yet')).toBeVisible()
    assert.deepEqual(errors, [])
    console.log('Search Brave QA passed')
  } catch (error) {
    await shot('failure')
    console.error(errors, (await page.locator('main').innerText()).slice(0, 600))
    throw error
  } finally {
    await browser.close()
    await server.close()
  }
})
