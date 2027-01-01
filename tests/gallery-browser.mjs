import { test, expect } from '@playwright/test'
import { examples } from '../src/galleryCatalog.ts'

// Each check starts at the actual public link, in its own empty browser context.
export function demo(name, action, run) {
  const [section, hint, target = section] = examples[name]
  test(name + ' — ' + action, async ({ page }) => {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === 'http://127.0.0.1:5198' && !url.pathname.startsWith('/api/')) return route.continue()
      errors.push('Unexpected request ' + url.pathname)
      await route.abort()
    })
    const light = process.env.SPAN_TEST_THEME === 'light'
    await page.goto('/components.html#component-' + name)
    if (light) await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await page.evaluate(() => navigator.brave?.isBrave())).toBe(true)
    const s = page.locator('#' + section)
    const role = (kind, label, root = s) =>
      root.getByRole(kind, { name: label, exact: typeof label === 'string' })
    const b = (n, x) => role('button', n, x)
    const tab = (n, x) => role('tab', n, x)
    const input = (n, x) => role('textbox', n, x)
    const text = (n, x = s) => x.getByText(n, { exact: typeof n === 'string' })
    const option = (n) => role('option', n, page)
    const key = (k) => page.keyboard.press(k)
    const d = page.locator('dialog[open]').last()
    await expect(page.locator('header [role=status]')).toHaveText(hint)
    await expect(page.locator('#' + target)).toBeInViewport()
    await run({ page, s, b, tab, input, text, role, option, key, d })
    expect(errors).toEqual([])
  })
}

export async function expectPriorityColors({ b, option }, root) {
  const light = process.env.SPAN_TEST_THEME === 'light'
  for (const [priority, color] of [
    ['Urgent', light ? 'rgb(180, 35, 24)' : 'rgb(234, 136, 134)'],
    ['High', light ? 'rgb(180, 71, 8)' : 'rgb(255, 153, 82)'],
    ['Medium', light ? 'rgb(139, 103, 0)' : 'rgb(242, 201, 76)'],
    ['Low', light ? 'rgb(37, 99, 199)' : 'rgb(88, 159, 255)'],
  ]) {
    await b(/^Priority,/, root).click()
    await expect(option(priority).locator('svg').first()).toHaveCSS('stroke', color)
    await option(priority).click()
    await expect(b('Priority, ' + priority, root).locator('svg').first()).toHaveCSS('stroke', color)
  }
  await b(/^Priority,/, root).click()
  await expect(option('No priority').locator('svg rect')).toHaveCount(3)
  await option('No priority').click()
  const cleared = b('Priority, No priority', root)
  await expect(cleared).toBeVisible()
  await expect(cleared.locator('svg rect')).toHaveCount(3)
}
