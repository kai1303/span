// Run against the built client. Keep the hover checks independent of a live workspace.
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5368 } })
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const data = exampleData('2026-12-26')
  const base = server.resolvedUrls.local[0] + '?example&role=em#/'
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ reducedMotion, viewport: { width: 1370, height: 860 } })
    page.setDefaultTimeout(5000)
    await page.route('**/api/**', (route) => {
      if (route.request().method() !== 'GET') return route.abort()
      const json = route.request().url().endsWith('/workspaces/example') ? { revision: 1, data } : []
      return route.fulfill({ json, headers: { ETag: '"1"' } })
    })
    const fill = (button) =>
      button.evaluate(async (el) => {
        const transitions = el.getAnimations().filter((a) => a.transitionProperty === 'background-color')
        await Promise.all(transitions.map((animation) => animation.finished))
        return getComputedStyle(el).backgroundColor
      })
    const leave = () => page.mouse.move(2, 2)
    for (const [route, name] of [
      ['tasks', 'Toggle breakdown'],
      ['knowledge', 'Trace connections'],
      ['hiring', 'More hiring views'],
      ['projects', 'Add filter'],
      ['team', 'Leo Tran · Open, 11'],
    ]) {
      await page.goto(base + route)
      const button = page.getByRole('button', { name, exact: true })
      await expect(button).toBeVisible()
      const idle = await fill(button)
      await button.hover()
      await expect(button).not.toHaveCSS('background-color', idle)
      await leave()
      await expect(button).toHaveCSS('background-color', idle)
      await expect.poll(() => button.evaluate((el) => el.style.backgroundColor)).toBe('')
      if (route === 'projects') {
        await button.click()
        await expect(button).toHaveAttribute('aria-expanded', 'true')
        const open = await fill(button)
        expect(open).not.toBe(idle)
        await leave()
        expect(await fill(button)).toBe(open)
        await page.keyboard.press('Escape')
        await expect(button).toHaveCSS('background-color', idle)
      }
    }
    const metric = page.getByRole('button', { name: 'Leo Tran · Open, 11' })
    const idle = await fill(metric)
    await metric.hover()
    const hovered = await fill(metric)
    await metric.click()
    await leave()
    await expect(metric).toHaveAttribute('aria-expanded', 'true')
    await expect(metric).not.toHaveCSS('background-color', hovered)
    await expect(metric).not.toHaveCSS('background-color', idle)
    await page.keyboard.press('Escape')
    await expect(metric).toBeFocused()
    await expect(metric).toHaveCSS('background-color', idle)
    await expect(metric).toHaveCSS('outline-style', 'solid')
    await page.close()
    console.log('Hover, open popover and keyboard focus passed with reduced motion set to', reducedMotion)
  }
} finally {
  await browser.close()
  await server.close()
}
