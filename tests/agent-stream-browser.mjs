import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import assert from 'node:assert/strict'
const target = 'http://127.0.0.1:5188'
// Control each response chunk independently so no timing assumptions are needed about the model.
const first = 'The new feature should preserve the current selection and the saved filters.'.repeat(34)
const rest =
  ' The acceptance criteria cover new input, updating existing items, and verifying that completed tasks remain unchanged.'.repeat(
    3,
  )
let sendMore, sendEnd
const plugin = {
  name: 'stub',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url.endsWith('/answers')) return next()
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' })
      res.write(JSON.stringify({ text: first }) + '\n')
      sendMore = () => res.write(JSON.stringify({ text: rest }) + '\n')
      sendEnd = () => res.end(JSON.stringify({ text: rest }) + '\n{"done":true}\n')
    })
  },
}
await isolatedWorkspace(async () => {
  const server = await preview({
    configFile: false,
    plugins: [plugin],
    preview: {
      host: '127.0.0.1',
      port: 5379,
      strictPort: true,
      proxy: { '/api': { target, changeOrigin: true, headers: { Origin: target } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' })
    let connection = 'ready'
    let polls = 0
    await page.route('**/agents', (r) => {
      polls++
      const checking = connection === 'pending'
      const connected = connection === 'ready'
      return r.fulfill({ json: [{ id: 'codex', installed: true, connected, checking, tools: true }] })
    })
    await page.route('**/agents/codex/models', (r) =>
      r.fulfill({ json: [{ id: 'fixture', label: 'fixture', default: true }] }),
    )
    await page.route('**/agents/codex/skills', (r) => r.fulfill({ json: [] }))
    page.setDefaultTimeout(12000)
    const warmed = page.waitForResponse('**/agents/codex/models')
    await page.goto('http://127.0.0.1:5379/?role=ic#/factory')
    const b = (name) => page.getByRole('button', { name, exact: true })
    await warmed
    connection = 'pending'
    const before = polls
    await b('Agent').click()
    const picker = page.locator('.cp-window .wa-chat-pickers')
    await expect.poll(() => polls).toBeGreaterThan(before + 1)
    await expect(picker).toContainText('Codex')
    await b('Close chat').click()
    await b('Agent').click()
    await expect(picker).toContainText('Codex')
    await expect(page.getByText('Checking agents…')).toHaveCount(0)
    connection = 'offline'
    await expect(page.getByRole('link', { name: 'Connect agent' })).toBeVisible()
    connection = 'ready'
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(picker).toContainText('Codex')
    console.log('Factory preloaded Codex, retained it during refresh, and handled sign-out and reconnect')
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('How does the new feature work?')
    await b('Send message').click()
    const log = page.locator('.cp-log')
    const md = log.locator('.ar-markdown')
    const thread = page.locator('.cp-thread')
    const metrics = () =>
      thread.evaluate((el) => ({ top: el.scrollTop, gap: el.scrollHeight - el.scrollTop - el.clientHeight }))
    await expect(md).toHaveText(first, { timeout: 12000 })
    await expect.poll(async () => (await metrics()).gap).toBeLessThan(3)
    console.log('initial', await metrics())
    await thread.hover()
    await page.mouse.wheel(0, -240)
    await expect.poll(async () => (await metrics()).gap).toBeGreaterThan(150)
    const up = await metrics()
    sendMore()
    await expect(md).toHaveText(first + rest, { timeout: 12000 })
    const reading = await metrics()
    console.log('paused', up, reading)
    assert(Math.abs(up.top - reading.top) < 4 && reading.gap > up.gap)
    await page.mouse.wheel(0, 5000)
    await expect.poll(async () => (await metrics()).gap).toBeLessThan(3)
    sendEnd()
    await expect(md).toHaveText(first + rest + rest, { timeout: 12000 })
    await expect.poll(async () => (await metrics()).gap).toBeLessThan(3)
    console.log('following again', await metrics())
    await expect(log.locator('.ar-word')).toHaveCount(0, { timeout: 6000 })
    await page.reload()
    await expect(log.locator('.ar-markdown')).toHaveText(first + rest + rest, { timeout: 9000 })
    assert.equal(await log.locator('.ar-word').count(), 0)
    console.log('history rendered without replay')
  } finally {
    await browser.close()
    await server.close()
  }
})
