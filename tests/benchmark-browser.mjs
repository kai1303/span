import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5298,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5188',
          changeOrigin: true,
          headers: { Origin: 'http://127.0.0.1:5188' },
        },
      },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (err) => errors.push(String(err)))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
    })
    const panel = page.getByRole('region', { name: 'Benchmarking' })
    const button = (name) => panel.getByRole('button', { name })
    const tab = (name) => panel.getByRole('tab', { name, exact: true }).click()
    const option = (name) => page.getByRole('option', { name, exact: true }).click()
    async function capture(name) {
      await page.mouse.move(0, 0)
      await panel.scrollIntoViewIfNeeded()
      // The selected tab's highlight travels between buttons before settling.
      await expect
        .poll(() =>
          panel.evaluate((root) =>
            [root, ...root.querySelectorAll('.bm-scroll,td,button')]
              .filter((el) => el.scrollWidth > el.clientWidth + 2)
              .map((el) => el.textContent),
          ),
        )
        .toEqual([])
      if (process.env.CAPTURE)
        await panel.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
    }
    const root = 'http://127.0.0.1:5298/?example&role='
    await page.goto(root + 'em#/insights')
    await expect(panel).toBeVisible({ timeout: 15000 })
    await expect(button(/All tasks, On roadmap, Current, 36.4%, 4 of 11/)).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await capture('projects')
    await button(/Choose groups/).click()
    await option('Payment migration')
    await page.keyboard.press('Escape')
    await expect(panel.getByRole('rowheader')).toHaveCount(2)
    await expect(button(/All tasks, Tasks, Current, 11,/)).toBeVisible()
    await button(/Payment migration, Cycle time, Current/).click()
    await expect(panel.getByText('Verify capture logs')).toBeVisible()
    await capture('cycle')
    await tab('Categories')
    await expect(panel.getByText('Verify capture logs')).toBeHidden()
    await button(/Benchmark detail/).click()
    await option('Previous period')
    await button(/Features, Tasks, Previous, 2,/).click()
    await expect(panel.getByText('Define checkout analytics events')).toBeVisible()
    await capture('previous')
    await button(/Bug fixes, Repairs, Current, 100%, 2 of 2/).click()
    await expect(panel.locator('.ins-drill')).toContainText('2 of 2')
    await page.setViewportSize({ width: 390, height: 844 })
    await tab('Projects')
    await expect(panel.getByRole('rowheader')).toHaveCount(3)
    await button(/Show all .* groups/).click()
    await expect(panel.getByRole('rowheader', { name: 'Usage analytics' })).toBeVisible()
    await button(/Show fewer groups/).click()
    await page.setViewportSize({ width: 390, height: 1120 })
    await capture('mobile')
    await page.goto(root + 'ic#/insights')
    await expect(panel).toBeVisible({ timeout: 15000 })
    await tab('Categories')
    await expect(panel.getByRole('table')).toBeVisible()
    await expect(button(/All tasks, Reopened, Current,/)).toBeVisible()
    await capture('ic')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})
