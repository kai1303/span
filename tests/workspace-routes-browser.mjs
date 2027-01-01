// Run with node tests/workspace-routes-browser.mjs after npm run build.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { pages, pagePath, searchPage } from '../src/shell/navigation.ts'
import { contributorPages } from '../src/shell/contributorNavigation.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5360 } })
const origin = server.resolvedUrls.local[0]
const pageTabs = {
  team: 'People Overview',
  delegation: 'People Overview',
  hiring: 'People Lifecycle',
  onboarding: 'People Lifecycle',
  offboarding: 'People Lifecycle',
  metrics: 'Metrics view',
  roadmap: 'Project review filters',
  risks: 'Risk review filters',
  commitments: 'Commitment filters',
  knowledge: 'Knowledge view',
  integrations: 'Integrations',
  factory: 'Factory view',
}
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  for (const [role, routes, space, data] of [
    ['em', pages, 'example', exampleData()],
    ['ic', contributorPages, 'ic-example', contributorExample()],
  ]) {
    for (const width of [1366, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' })
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/*', (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (!request.url().startsWith(origin)) return route.abort()
        if (!url.pathname.startsWith('/api/')) return route.continue()
        if (url.pathname === '/api/v1/workspaces/' + space && request.method() === 'GET')
          return route.fulfill({ json: { revision: 1, data }, headers: { ETag: '"1"' } })
        // Knowledge can request a search index. Exercise the offline fallback.
        if (url.pathname === '/api/v1/workspaces/' + space + '/search' && request.method() === 'POST')
          return route.fulfill({ status: 503, json: {} })
        if (request.method() !== 'GET') {
          errors.push(request.method() + ' ' + url.pathname)
          return route.abort()
        }
        return route.fulfill({ json: [] })
      })
      for (const route of [...routes, searchPage]) {
        const path = pagePath(route)
        const label = role + ' ' + width + ' ' + path
        await page.goto(origin + '?example&role=' + role + '#/' + path)
        await expect
          .poll(async () => (await page.title()).replace(/^\(\d+\) /, ''), { message: label })
          .toBe(route.label + ' · Span')
        const content = page.locator('main > .scroll')
        await expect(content, label).toBeVisible()
        await expect(content, label).toContainText(/\S/)
        await expect(
          content.getByRole('status', { name: 'Loading ' + route.label, exact: true }),
          label,
        ).toHaveCount(0)
        const title = page.locator('main > .em-head > a.clip')
        if (width === 390 && (await title.count())) {
          for (const mobileWidth of [320, 390]) {
            await page.setViewportSize({ width: mobileWidth, height: 844 })
            await page.evaluate(() => document.fonts.ready)
            const fits = await title.evaluate((link) => {
              const text = document.createRange()
              text.selectNodeContents(link)
              return text.getBoundingClientRect().width <= link.getBoundingClientRect().width
            })
            assert.ok(fits, role + ' ' + mobileWidth + ' ' + path + ' header title truncated')
          }
        }
        const name = pageTabs[path]
        if (name) {
          const header = page.locator('main > header')
          await expect(header.getByRole('tablist'), label).toHaveCount(0)
          const tabs = content.getByRole('tablist', { name, exact: true })
          await expect(tabs, label).toBeVisible()
          await expect(tabs.getByRole('tab', { selected: true }), label).toBeInViewport()
          assert.equal(
            await tabs.evaluate((el) => new Set([...el.children].map((tab) => tab.offsetTop)).size),
            1,
            label,
          )
        }
        if (path === 'roadmap' && width === 390) {
          await page.setViewportSize({ width: 320, height: 844 })
          const period = content.getByRole('tablist', { name: 'Planning window' })
          await expect(period).toBeInViewport({ ratio: 1 })
          assert.ok(await content.evaluate((el) => el.scrollWidth <= el.clientWidth), role + ' 320 roadmap')
          assert.ok(
            await period
              .locator('.ds-segment-label')
              .evaluateAll(
                (labels) => labels.length === 3 && labels.every((el) => el.clientWidth >= el.scrollWidth),
              ),
            role + ' 320 planning window labels',
          )
          await page.setViewportSize({ width, height: 844 })
        }
        assert.deepEqual(errors, [], label)
        console.log(label)
      }
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await server.close()
}
