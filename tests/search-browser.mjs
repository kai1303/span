import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { draftItem } from '../src/workspace.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const api = 'http://127.0.0.1:5188'
  const server = await preview({
    build: { outDir: process.env.SPAN_SEARCH_DIST ?? 'dist' },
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
    const panel = page.locator('.ws-search')
    await expect(panel).toHaveAttribute('data-engine', 'meilisearch')
    await input.fill('payment type:project')
    await expect(panel).not.toHaveAttribute('data-cached', 'true')
    await expect(panel).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows.filter({ hasText: 'Payment migration' }).first()).toBeVisible()
    // Hold the refresh response until the previous page has painted.
    let release
    const blocked = new Promise((resolve) => {
      release = resolve
    })
    const route = '**/example/search'
    await page.route(route, async (r) => {
      const request = r.request().postDataJSON()
      if (!request.knowledge && request.q === 'payment') await blocked
      await r.continue()
    })
    try {
      const refresh = page.waitForRequest(
        (req) =>
          req.url().endsWith('/example/search') &&
          req.postDataJSON().q === 'payment' &&
          !req.postDataJSON().knowledge,
      )
      await input.fill('payment')
      await refresh
      await expect(panel).toHaveAttribute('data-cached', 'true')
      await expect(rows.first()).toContainText(/payment/i)
    } finally {
      release()
    }
    await expect(panel).not.toHaveAttribute('data-cached', 'true')
    await page.unroute(route)
    await expect(panel).toHaveAttribute('data-engine', 'meilisearch')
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
    const picker = page.locator('.ws-choices')
    const option = (name) => picker.getByRole('option', { name })
    await input.fill(':')
    await expect(option(/^type:/)).toHaveAttribute('aria-selected', 'true')
    await expect(option(/^type:/).locator('.ds-two-tone')).toBeVisible()
    await shot('completion')
    await key('ArrowDown')
    await key('Enter')
    await expect(input).toHaveValue('is:')
    await expect(option(/^open/)).toBeVisible()
    await expect(option(/^open/).locator('.ds-two-tone')).toBeVisible()
    await key('Enter')
    await expect(input).toHaveValue('is:open')
    await expect(picker).toHaveCount(0)
    await input.pressSequentially(' proj')
    await expect(option(/^project:/)).toBeVisible()
    await key('Tab')
    await expect(input).toHaveValue('is:open project:')
    await input.pressSequentially('pay')
    await shot('projects')
    await option(/Payment migration/).click()
    await expect(input).toHaveValue('is:open project:"Payment migration"')
    await expect(input).toBeFocused()
    await input.fill('type:task is:cl review')
    await key('Home')
    for (let i = 0; i < 'type:task is:cl'.length; i++) await key('ArrowRight')
    await expect(option(/^closed/)).toBeVisible()
    await key('Tab')
    await expect(input).toHaveValue('type:task is:closed review')
    assert.equal(await input.evaluate((el) => el.selectionStart), 'type:task is:closed'.length)
    await input.fill('assignee:ma')
    await expect(option(/Maya Chen/)).toBeVisible()
    await key('Escape')
    await expect(picker).toHaveCount(0)
    await expect(input).toHaveValue('assignee:ma')
    await input.fill('before:2026-02-30')
    await expect(page.getByText(/Use a valid date/)).toBeVisible()
    await expect(rows).toHaveCount(0)
    await input.fill('type:project is:open assignee:leo')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows.filter({ hasText: 'Payment migration' })).toHaveCount(1)
    await input.fill('is:open assignee:me')
    await page.getByRole('tab', { name: /^Tasks/ }).click()
    await button('Filter results').click()
    await button(/^Project, All/).click()
    await page.getByRole('option', { name: 'Payment migration' }).click()
    await key('Escape')
    await button(/^Sort results/).click()
    await page.getByRole('option', { name: 'Last updated' }).click()
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText('Review API proposal')
    const saved = button('Saved searches')
    const name = page.getByRole('textbox', { name: 'Search name' })
    await saved.click()
    await name.fill('My open tasks')
    await shot('save')
    await button('Save search').click()
    await page.reload()
    await expect(button('Run My open tasks')).toBeVisible()
    await shot('saved')
    await button('Run My open tasks').click()
    await expect(input).toHaveValue('is:open assignee:me')
    await expect(button('Remove Project filter Payment migration')).toBeVisible()
    await expect(button('Sort results, Last updated')).toBeVisible()
    await expect(page.getByRole('tab', { name: /^Tasks/ })).toHaveAttribute('aria-selected', 'true')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText('Review API proposal')
    await input.fill('is:closed')
    await saved.click()
    await name.fill('Closed work')
    await button('Update search').click()
    await page.reload()
    await button('Run Closed work').click()
    await expect(input).toHaveValue('is:closed')
    await expect(rows.first()).toContainText('Complete rollback test')
    await saved.click()
    await button('Delete Closed work').click()
    await page
      .getByRole('dialog', { name: 'Saved searches' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click()
    await page.reload()
    await expect(input).toBeVisible()
    await expect(button('Run Closed work')).toHaveCount(0)
    await button('Search operators').click()
    await shot('operators')
    await button(/^My identity/).click()
    await page.getByRole('option', { name: 'Maya Chen' }).click()
    await button('assignee:me').click()
    await expect(input).toHaveValue('assignee:me')
    await input.fill('type:project assignee:me')
    await expect(rows.filter({ hasText: 'Platform reliability' })).toHaveCount(1)
    await expect(rows.filter({ hasText: 'Payment migration' })).toHaveCount(0)
    await input.fill('Who owns Payment migration?')
    await expect(page.locator('.ws-knowledge').first()).toContainText('Leo Tran')
    await page.getByRole('tab', { name: 'Knowledge', exact: true }).click()
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch', { timeout: 20000 })
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText('Leo Tran')
    await shot('kb')
    await input.fill(':')
    await expect(picker.getByRole('option')).toHaveCount(2)
    await input.fill('type:pro')
    await option(/^project /i).click()
    await input.pressSequentially(' domain:del')
    await key('Enter')
    await expect(input).toHaveValue('type:project domain:Delivery')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows.filter({ hasText: 'Payment migration' })).toHaveCount(1)
    const related = page.getByRole('switch', { name: 'Include related results' })
    await related.click()
    await saved.click()
    await name.fill('Delivery projects')
    await button('Save search').click()
    await page.reload()
    await button('Run Delivery projects').click()
    await expect(related).toBeChecked()
    await expect(page.getByRole('tab', { name: 'Knowledge', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(input).toHaveValue('type:project domain:Delivery')
    await expect(rows.filter({ hasText: 'Payment migration' })).toHaveCount(1)
    await related.click()
    await input.fill('Paymnt migration')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows.first()).toContainText('Payment migration')
    await rows.first().click()
    await expect(page).toHaveURL(/#\/knowledge\?node=migrate$/)
    const graph = page.locator('.kg-page')
    await expect(
      graph.getByRole('button', { name: 'Payment migration', exact: true, pressed: true }),
    ).toBeVisible()
    await page.getByRole('tab', { name: 'Explorer' }).click()
    const find = page.getByRole('searchbox', { name: 'Search knowledge' })
    await find.fill('Paymnt migration')
    await expect(graph).toHaveAttribute('data-engine', 'meilisearch')
    await expect(graph.locator('.kg-row').first()).toContainText('Payment migration')
    await shot('explorer')
    if (process.env.SPAN_TEST_EMBEDDINGS) {
      await graph.getByRole('button', { name: 'Search filters' }).click()
      await graph.getByRole('switch', { name: 'Include related results' }).click()
      await page.keyboard.press('Escape')
      await find.fill('credit transaction failure')
      await expect(graph).toHaveAttribute('data-engine', 'meilisearch', { timeout: 30000 })
      await expect(graph.locator('.kg-row').first()).toBeVisible()
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(site + '?example&role=em#/search')
    await input.fill('payment')
    await page.getByRole('tab', { name: 'Knowledge', exact: true }).click()
    await expect(rows.first()).toBeVisible()
    await shot('kb-mobile')
    assert(await page.locator('.ws-tools').evaluate((el) => el.scrollWidth <= el.clientWidth))

    await page.goto(site + '?example&role=ic#/search')
    await expect(input).toBeVisible()
    await expect(button('Run Delivery projects')).toHaveCount(0)
    await button('Search operators').click()
    await expect(button(/^My identity, Personal tasks/)).toBeVisible()
    await shot('operators-mobile')
    await key('Escape')
    await input.fill('type:')
    await expect(option(/^task /)).toBeVisible()
    await shot('completion-mobile')
    assert(
      await picker.evaluate(
        (el) => el.getBoundingClientRect().right <= window.innerWidth && el.scrollWidth <= el.clientWidth,
      ),
    )
    await option(/^task /).click()
    await expect(input).toHaveValue('type:task')
    await input.fill('export')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows.first()).toContainText(/export/i)
    await shot('mobile')
    await page.route('**/ic-example/search', (route) => route.abort())
    await input.fill('benchmark type:task')
    await expect(engine).toHaveAttribute('data-engine', 'fallback')
    await expect(rows.filter({ hasText: 'Benchmark the new index' })).toHaveCount(1)
    await page.unroute('**/ic-example/search')
    assert(await page.locator('.ws-found').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await input.fill('')
    await expect(button('taskreview')).toHaveCount(0)
    await page.goto(site + '?role=ic#/search')
    await expect(page.getByText('No records to search yet')).toBeVisible()
    const url = api + '/api/v1/workspaces/example'
    const { revision } = await (await fetch(url)).json()
    const data = { items: [], descriptions: {} }
    for (let i = 0; i < 115; i++)
      data.items.push({
        ...draftItem('issue'),
        id: 'atlas' + i,
        title: 'Atlas ' + i,
        body:
          i === 0
            ? 'Timeout budgeting.\n' +
              'Deployment notes. '.repeat(60) +
              '\nIf the payment timeout exceeds five seconds, retry the request once.'
            : '',
        updated: 1700000000000 + i,
      })
    const add = await fetch(url + '/imports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"' },
      body: JSON.stringify(data),
    })
    assert(add.ok, await add.text())
    await page.setViewportSize({ width: 1280, height: 810 })
    await page.goto(site + '?example&role=em#/search')
    await page.getByRole('tab', { name: /^Tasks/ }).click()
    await input.fill('Atlas')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows).toHaveCount(50)
    const nextPage = page.waitForResponse(
      (r) =>
        r.url().endsWith('/example/search') && r.status() === 200 && r.request().postDataJSON().page === 2,
    )
    await button('Show more results').click()
    const batch = await (await nextPage).json()
    assert.equal(batch.hits.length, 50)
    assert.equal(batch.total, 115)
    await expect(rows).toHaveCount(100)
    await button('Show more results').click()
    await expect(rows).toHaveCount(115)
    assert.equal(new Set(await rows.locator('.ws-title > span').allTextContents()).size, 115)
    await expect(button('Show more results')).toHaveCount(0)
    await input.fill('payment timeout')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    const snippet = rows.filter({ hasText: 'Atlas 0' }).locator('.ws-title small')
    await expect(snippet).toContainText('If the payment timeout exceeds five seconds')
    await expect(snippet.locator('mark')).toHaveCount(2)
    await shot('context')
    await input.fill('Atlas 114')
    await expect(rows).toHaveCount(1)
    await page.getByRole('tab', { name: 'Knowledge', exact: true }).click()
    await input.fill('Atlas')
    await expect(engine).toHaveAttribute('data-engine', 'meilisearch')
    await expect(rows).toHaveCount(50)
    await button('Show more results').click()
    await expect(rows).toHaveCount(100)
    await page.goto(site + '?example&role=em#/knowledge')
    await page.getByRole('tab', { name: 'Explorer' }).click()
    await find.fill('Atlas')
    await expect(graph).toHaveAttribute('data-engine', 'meilisearch')
    await expect(graph.locator('.kg-row')).toHaveCount(100)
    await button('Next results').click()
    await expect(graph).toHaveAttribute('data-engine', 'meilisearch')
    await expect(graph.locator('.kg-row')).toHaveCount(15)
    await button('Previous results').click()
    await expect(graph.locator('.kg-row')).toHaveCount(100)
    // The Atlas fixture was updated November 14 in New York. Advance an open
    // search across midnight, then reopen it to check what was persisted.
    const rolling = await browser.newPage({ timezoneId: 'America/New_York', reducedMotion: 'reduce' })
    rolling.on('pageerror', (e) => errors.push(String(e)))
    await rolling.clock.install({ time: new Date('2023-11-20T23:59:00-05:00') })
    await rolling.goto(site + '?example&role=em#/search')
    const query = rolling.getByRole('searchbox', { name: 'Search workspace' })
    const results = rolling.locator('.ws-row')
    const search = rolling.locator('.ws-search')
    const rollingButton = (name) => rolling.getByRole('button', { name, exact: true })
    await query.fill('Atlas updated:week')
    await expect(rolling.getByRole('option')).toHaveCount(2)
    await query.fill('Atlas updated:')
    await expect(rolling.getByRole('option')).toHaveCount(3)
    const week = rolling.getByRole('option', { name: /Last 7 days/ })
    await expect(week).toContainText('Nov 14 – Nov 20')
    if (process.env.SPAN_QA_DIR)
      await rolling.screenshot({ path: process.env.SPAN_QA_DIR + '/search-relative.png' })
    await week.click()
    await expect(query).toHaveValue('Atlas updated:7d')
    await expect(search).toHaveAttribute('data-engine', 'meilisearch')
    await expect(results).toHaveCount(50)
    await rollingButton('Saved searches').click()
    await rolling.getByRole('textbox', { name: 'Search name' }).fill('This past week')
    await rollingButton('Save search').click()
    await rollingButton('Show more results').click()
    await expect(results).toHaveCount(100)
    const nextDay = rolling.waitForRequest(
      (r) =>
        r.url().endsWith('/example/search') &&
        r.postDataJSON().filters?.after === Date.parse('2023-11-15T00:00:00-05:00'),
    )
    await rolling.clock.fastForward(61000)
    const params = (await nextDay).postDataJSON()
    assert.equal(params.filters.before, Date.parse('2023-11-22T00:00:00-05:00'))
    assert.equal(params.page, 1)
    await expect(search).toHaveAttribute('data-engine', 'meilisearch')
    await expect(results).toHaveCount(0)
    await rolling.reload()
    await rollingButton('Run This past week').click()
    await expect(query).toHaveValue('Atlas updated:7d')
    await expect(search).toHaveAttribute('data-engine', 'meilisearch')
    await expect(results).toHaveCount(0)
    await query.fill('Atlas after:2023-11-14 before:2023-11-15')
    await expect(search).toHaveAttribute('data-engine', 'meilisearch')
    await expect(results).toHaveCount(50)
    await rolling.close()
    assert.deepEqual(errors, [])
    console.log('Search Brave QA passed')
  } catch (error) {
    await shot('failure')
    console.error(
      errors,
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(0, 600),
    )
    throw error
  } finally {
    await browser.close()
    await server.close()
  }
})
