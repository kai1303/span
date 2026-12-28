import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5351 } })
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const home = server.resolvedUrls.local[0] + '?example&role=em#/home'
  const data = exampleData('2026-12-26')
  const errors = []
  for (const width of [912, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 854 },
      hasTouch: width === 390,
      reducedMotion: width === 390 ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(5000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/api/**', (route) => {
      if (route.request().method() !== 'GET') return route.abort()
      const json = route.request().url().endsWith('/workspaces/example') ? { revision: 1, data } : []
      return route.fulfill({ json, headers: { ETag: '"1"' } })
    })
    await page.goto(home)
    const maya = page.getByRole('button', { name: /Maya Chen 13 open actions/ })
    const dialog = page.getByRole('dialog')
    const button = (name) => dialog.getByRole('button', { name })
    await maya.scrollIntoViewIfNeeded()
    const moving = await maya.evaluate(async (row) => {
      row.click()
      await new Promise(requestAnimationFrame)
      const style = getComputedStyle(document.querySelector('dialog[data-size="corner"]'))
      return Number(style.opacity) < 1 && new DOMMatrix(style.transform).m42 > 0
    })
    assert.equal(moving, width === 912)
    await expect(dialog).toHaveCSS('opacity', '1')
    if (moving) {
      // Reopen before the exit completes. The old panel must not intercept input or leave a duplicate.
      const closing = await maya.evaluate(async (row) => {
        const panel = document.querySelector('dialog[data-size="corner"]')
        panel.querySelector('[aria-label="Close"]').click()
        await new Promise(requestAnimationFrame)
        const leaving = panel.isConnected && panel.inert && document.activeElement === row
        row.click()
        return leaving
      })
      assert.ok(closing)
      await expect(page.locator('dialog[data-size="corner"]')).toHaveCount(1)
      await expect(dialog).toHaveCSS('opacity', '1')
    }
    await expect(dialog).toHaveAccessibleName('Team member')
    await expect(maya).toHaveAttribute('data-previewed', 'true')
    const next = button(/Next 1:1/)
    await expect(next).toContainText('Today · 11:00 · 45 min')
    const actions = dialog.getByRole('region', { name: 'Open actions' })
    await expect(actions.locator('.preview-list-row')).toHaveCount(4)
    await expect(actions).toContainText('Share the reliability review with Support')
    await page.evaluate(() => document.fonts.ready)
    if (process.env.CAPTURE)
      await page.screenshot({
        path: process.env.CAPTURE + '/member-' + width + '.png',
        animations: 'disabled',
      })
    await button('Show all 13').click()
    await expect(actions.locator('.preview-list-row')).toHaveCount(13)
    await expect(actions).toContainText('Export the adoption report')
    assert.equal(await actions.evaluate((node) => node.scrollWidth <= node.clientWidth + 8), true)
    await button(/Export the adoption report/).click()
    await expect(dialog).toContainText('Export the adoption report')
    await button('Back to team member').click()
    await expect(maya).toHaveAttribute('data-previewed', 'true')
    await next.click()
    await expect(dialog).toContainText('1:1 with Maya')
    await button('Back to team member').click()
    await expect(dialog).toHaveAccessibleName('Team member')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(maya).toBeFocused()
    await page.getByRole('button', { name: /Leo Tran 11 open actions/ }).click()
    await expect(dialog).toContainText('Not scheduled')
    await expect(button('Show all 11')).toBeVisible()
    await button('Close').click()
    const project = page.getByRole('button', { name: /Payment migration Commitment overdue Off track/ })
    await project.click()
    await expect(project).toHaveAttribute('data-previewed', 'true')
    await expect(dialog).toHaveAccessibleName('Project health')
    await expect(dialog).toContainText('Commitment overdue')
    const tasks = dialog.getByRole('region', { name: 'Open tasks' })
    const risks = dialog.getByRole('region', { name: 'Risks' })
    const deadlines = dialog.getByRole('region', { name: 'Upcoming deadlines' })
    await expect(tasks).toContainText('Overdue · Dec 23')
    await expect(risks).toContainText('High · Dec 28')
    await expect(deadlines).toContainText('Approve the staged rollout')
    await expect(deadlines).not.toContainText('Provider certification pending')
    await expect(dialog).toHaveCSS('opacity', '1')
    if (process.env.CAPTURE)
      await page.screenshot({
        path: process.env.CAPTURE + '/project-' + width + '.png',
        animations: 'disabled',
      })
    await tasks.getByRole('button', { name: 'Show all 5' }).click()
    await expect(tasks.locator('.preview-list-row')).toHaveCount(5)
    await expect(tasks).not.toContainText('Complete rollback test')
    await tasks.getByRole('button', { name: /Rehearse regional rollback/ }).click()
    await expect(dialog).toContainText('Rehearse regional rollback')
    await button('Back to project').click()
    await risks.getByRole('button', { name: /Provider certification pending/ }).click()
    await expect(dialog).toContainText('Provider certification pending')
    await button('Back to project').click()
    await deadlines.getByRole('button', { name: 'Show all 8' }).click()
    await expect(deadlines).toContainText('Project target')
    await expect(deadlines).toContainText('Jan 5, 2027')
    await expect(deadlines).toContainText('Provider certification pending')
    await expect(deadlines).not.toContainText('Reconcile duplicate receipts')
    assert.equal(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    await deadlines.getByRole('button', { name: /Share the launch checklist/ }).click()
    await expect(dialog).toContainText('Share the launch checklist')
    await button('Back to project').click()
    await page.keyboard.press('Escape')
    await expect(project).toBeFocused()
    await maya.click()
    await expect(dialog).toHaveAccessibleName('Team member')
    await expect(dialog).toHaveCSS('opacity', '1')
    if (width === 912) {
      // An outside click can also be the next row's opening click.
      await project.click({ position: { x: 25, y: 18 } })
      await expect(dialog).toHaveAccessibleName('Project health')
      await expect(maya).not.toHaveAttribute('data-previewed', 'true')
      await button('Status, In Progress').click()
      await dialog.getByRole('combobox').click()
      await page.keyboard.press('Escape')
      await button('Edit record').click()
      const editor = page.getByRole('dialog', { name: 'Edit project' })
      await editor.getByRole('textbox', { name: 'Project name' }).click()
      await expect(project).toHaveAttribute('data-previewed', 'true')
      await editor.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(dialog).toHaveAccessibleName('Project health')
      await page.mouse.click(2, 2)
    } else {
      await page.touchscreen.tap(2, 2)
    }
    await expect(page.locator('dialog[data-size="corner"]')).toHaveCount(0)
    await expect(page.locator('[data-previewed="true"]')).toHaveCount(0)
    assert.equal(page.url(), home)
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
