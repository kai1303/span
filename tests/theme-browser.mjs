// Run after npm run build. Use a fresh browser profile and synthetic data only.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { emptyWorkspace } from '../src/workspace.ts'

const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 5379, strictPort: false },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
const site = server.resolvedUrls.local[0]

async function lightSurface(element) {
  await expect(element).toBeVisible()
  const color = await element.evaluate((node) => getComputedStyle(node).backgroundColor)
  expect(color).toMatch(/^rgb\(2\d\d, 2\d\d, 2\d\d\)$/)
}

try {
  for (const role of ['ic', 'em']) {
    const page = await browser.newPage({ colorScheme: 'light', reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== new URL(site).origin) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (page.url().endsWith('#/profile') && route.request().method() !== 'GET') {
        errors.push(route.request().method() + ' ' + url.pathname)
        return route.abort()
      }
      if (/^\/api\/v1\/workspaces\/(ic|personal)$/.test(url.pathname))
        return route.fulfill({ json: { revision: 1, data: emptyWorkspace }, headers: { ETag: '"1"' } })
      return route.fulfill({ status: 503, json: { title: 'Offline' } })
    })
    const root = page.locator('html')
    const theme = async (name) => {
      await expect(root).toHaveAttribute('data-theme', name)
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
        'content',
        name === 'light' ? '#f5f6f8' : '#09090a',
      )
    }
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    const profile = nav.getByRole('link', { name: 'Profile', exact: true })
    const integrations = nav.getByRole('link', { name: 'Integrations', exact: true })
    const control = page.getByRole('tablist', { name: 'Theme' })
    const tab = (name) => control.getByRole('tab', { name, exact: true })
    const choose = async (name) => {
      await tab(name).click()
      await expect(tab(name)).toHaveAttribute('aria-selected', 'true')
    }
    await page.goto(site + '?role=' + role + '#/profile')
    await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible()
    await expect(page).toHaveTitle(/^(\(\d+\) )?Profile · Span$/)
    await expect(profile).toBeInViewport({ ratio: 1 })
    await expect(profile).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByText('Theme')).toHaveCount(0)
    await expect(page.locator('header.topbar').getByText(/^New/)).toHaveCount(0)
    const identity = page.getByRole('region', { name: 'Identity' })
    const field = identity.getByRole('textbox', { name: 'Display name' })
    const button = (name) => identity.getByRole('button', { name, exact: true })
    await expect(field).toHaveValue('')
    await expect(identity.locator('.ds-initials')).toHaveText(role.toUpperCase())
    await field.fill('   ')
    await expect(button('Save')).toBeDisabled()
    await field.fill('Draft')
    await button('Cancel').click()
    await expect(field).toHaveValue('')
    await field.fill('  Local Name  ')
    await button('Save').click()
    await expect(identity.locator('.ds-initials')).toHaveText('LN')
    await expect(tab('Dark')).toHaveAttribute('aria-selected', 'true')
    await theme('dark')
    await choose('Light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await theme('light')
    await page.reload()
    await expect(tab('Light')).toHaveAttribute('aria-selected', 'true')
    await expect(field).toHaveValue('Local Name')
    await button('Reset').click()
    await expect(field).toHaveValue('')
    await integrations.click()
    await lightSurface(page.locator('.ic-app').first())
    await lightSurface(page.locator('.ds-selection').first())
    await page.getByRole('button', { name: 'Agent', exact: true }).click()
    await lightSurface(page.locator('.cp-compose').first())
    await lightSurface(page.locator('.cp-prompts').first())
    await expect(page.locator('.cp-prompts .clip').first()).toHaveCSS('color', 'rgb(23, 25, 31)')
    await page.reload()
    await profile.click()
    await expect(field).toHaveValue('')
    await integrations.click()
    await expect(integrations).toHaveAttribute('aria-current', 'page')
    await page.keyboard.press('g')
    await page.keyboard.press('m')
    await expect(profile).toHaveAttribute('aria-current', 'page')
    await integrations.click()
    await expect(integrations).toHaveAttribute('aria-current', 'page')
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: 'Command menu' }).fill('Go to Profile')
    await page.getByRole('option', { name: /Go to Profile/ }).click()
    await expect(profile).toHaveAttribute('aria-current', 'page')
    await page.setViewportSize({ width: 320, height: 700 })
    await tab('Light').press('ArrowRight')
    await expect(tab('Dark')).toHaveAttribute('aria-selected', 'true')
    await theme('dark')
    assert.ok(await page.locator('main > .scroll').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await choose('System')
    await theme('dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await theme('light')
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto(site + 'components.html#component-DatePicker')
    await theme('light')
    await lightSurface(page.locator('.it-compose').first())
    await page.getByRole('button', { name: 'Target date', exact: true }).first().click()
    await lightSurface(page.locator('.ds-date').last())
    await page.emulateMedia({ colorScheme: 'dark' })
    await theme('dark')
    assert.deepEqual(errors, [])
    await page.close()
    console.log(role, 'theme, system changes, workspace and gallery passed')
  }
} finally {
  await browser.close()
  await server.close()
}
