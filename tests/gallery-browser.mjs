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
    await page.goto('/components.html#component-' + name)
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
