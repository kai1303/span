// Run after npm run build. Hold each startup step open without contacting a workspace.
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5367 } })
const origin = server.resolvedUrls.local[0]
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  for (const { width, theme, reduced } of [
    { width: 1366, theme: 'dark', reduced: false },
    { width: 390, theme: 'light', reduced: false },
    { width: 390, theme: 'dark', reduced: true },
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    })
    await page.addInitScript((theme) => localStorage.setItem('span.theme.v1', theme), theme)
    const app = Promise.withResolvers()
    const workspace = Promise.withResolvers()
    const blogs = Promise.withResolvers()
    const factoryModule = Promise.withResolvers()
    const factory = Promise.withResolvers()
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== new URL(origin).origin) return route.abort()
      if (/^\/assets\/App-.*\.js$/.test(url.pathname)) await app.promise
      if (/^\/assets\/Factory-.*\.js$/.test(url.pathname)) await factoryModule.promise
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (url.pathname === '/api/v1/workspaces/personal') {
        await workspace.promise
        return route.fulfill({ json: { revision: 1, data: exampleData() }, headers: { ETag: '"1"' } })
      }
      if (url.pathname === '/api/v1/workspaces/ic/tech-blogs') await blogs.promise
      if (url.pathname === '/api/v1/workspaces/ic') {
        return route.fulfill({ json: { revision: 1, data: contributorExample() }, headers: { ETag: '"1"' } })
      }
      if (url.pathname === '/api/v1/workspaces/ic/factory') await factory.promise
      return route.fulfill({ status: 503, json: { title: 'Offline fixture' } })
    })

    async function checkLogo(name) {
      const logo = page.getByRole('status', { name, exact: true })
      await expect(logo).toBeVisible()
      await expect(logo).toHaveText('')
      await expect(logo).toHaveCSS('width', '96px')
      await expect(logo).toHaveCSS('filter', theme === 'light' ? 'invert(1)' : 'none')
      await expect(logo.locator('canvas')).toHaveCount(0)
      await expect(logo.locator('svg image')).toHaveAttribute('href', '/span-1024.png')
      if (reduced) await expect(logo).toHaveCSS('mask-image', 'none')
      else {
        await expect(logo).toHaveCSS('mask-image', /linear-gradient/)
        const position = () => logo.evaluate((el) => getComputedStyle(el).maskPosition)
        const first = await position()
        await expect.poll(position).not.toBe(first)
      }
      return logo
    }

    await page.goto(origin + '?role=em#/home', { waitUntil: 'domcontentloaded' })
    const opening = await checkLogo('Opening Span')
    const box = await opening.boundingBox()
    expect(box.x + box.width / 2).toBeCloseTo(width / 2)
    expect(box.y + box.height / 2).toBeCloseTo(422)
    const request = page.waitForRequest('**/api/v1/workspaces/personal')
    app.resolve()
    await request
    await checkLogo('Opening Span')
    workspace.resolve()
    await expect(opening).toHaveCount(0)
    await expect(page.locator('.em-home')).toBeVisible()

    await page.goto(origin + '?role=em#/blogs')
    const reader = await checkLogo('Opening Tech blogs')
    blogs.resolve()
    await expect(reader).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Retry', exact: true }).first()).toBeVisible()

    await page.goto(origin + '?role=ic#/factory', { waitUntil: 'domcontentloaded' })
    const extension = await checkLogo('Loading Software factory')
    const beforeBoard = await extension.boundingBox()
    factoryModule.resolve()
    const board = await checkLogo('Loading factory')
    expect(await board.boundingBox()).toEqual(beforeBoard)
    if (process.env.SPAN_QA_DIR) {
      await page.screenshot({ path: process.env.SPAN_QA_DIR + '/factory-' + theme + '-' + width + '.png' })
    }
    factory.resolve()
    await expect(board).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible()
    await page.close()
    console.log('Startup, Tech blogs and Factory loading passed', { width, theme, reduced })
  }
} finally {
  await browser?.close()
  await server.close()
}
