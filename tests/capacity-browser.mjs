import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5297,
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
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const shot = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
    }
    await page.goto('http://127.0.0.1:5297/?example&role=em#/capacity')
    await expect(page.getByText('Human capacity', { exact: true })).toBeVisible()
    await shot('capacity')
    await click('Add work')
    await page.getByRole('option', { name: 'Tune queue saturation alerts' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Retire duplicate pager alerts')
    await expect(page.getByLabel('Implementation (h)')).toHaveValue('4')
    await expect(page.getByLabel('Review (h)')).toHaveValue('1')
    await shot('suggestion')
    await click('Use manual hours')
    await expect(page.getByLabel('Implementation (h)')).toHaveValue('')
    await click('Cancel')
    await expect(page.locator('.cap-metrics')).toContainText('91h')
    await click('Estimate Move recurring payments to the new provider')
    await shot('estimates')
    await page.getByLabel('Preparation (h)').fill('1')
    await page.getByLabel('Agent runtime (h)').fill('4')
    await page.getByLabel('Verification (h)').fill('3')
    await page.getByRole('tab', { name: 'Agent-led' }).click()
    await expect(page.getByText('Maya Chen', { exact: true }).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('after this change')
    await click('Apply estimate')
    await expect(page.locator('.cap-metrics')).toContainText('77h')
    await expect(page.locator('.cap-metrics')).toContainText('25h')
    await click('Save scenario')
    await page.getByLabel('Scenario name').fill('Launch')
    await click('Save copy')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.reload()
    await expect(page.getByText('Launch', { exact: true }).first()).toBeVisible()
    await click('Estimate Move recurring payments to the new provider')
    await expect(page.getByLabel('Verification (h)')).toHaveValue('3')
    await expect(page.getByRole('tab', { name: 'Agent-led' })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.cap-tools').scrollIntoViewIfNeeded()
    await shot('capacity-mobile')
    assert.ok(await page.locator('.cap').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Availability')
    await shot('availability')
    await page.getByLabel('Unplanned work (%)').fill('100')
    await click('Apply availability')
    await expect(page.getByText('0h', { exact: true }).first()).toBeVisible()
    await page.locator('.cap-tools .ds-trigger').click()
    await page.getByRole('option', { name: 'New scenario' }).click()
    await click('Discard changes')
    await expect(page.getByText(/incomplete$/).first()).toBeVisible()
    await page.getByRole('tab', { name: '1 week', exact: true }).click()
    await click('Remove Move recurring payments to the new provider from scenario')
    await click('Add work')
    await page.getByRole('option', { name: 'Move recurring payments to the new provider' }).click()
    await click('Cancel')
    await expect(
      page.getByRole('button', { name: 'Estimate Move recurring payments to the new provider' }),
    ).toHaveCount(0)
    await click('Add work')
    await page.getByRole('option', { name: 'Move recurring payments to the new provider' }).click()
    await page.getByLabel('Implementation (h)').fill('8')
    await page.getByLabel('Review (h)').fill('1')
    await page.getByRole('dialog').locator('.ds-trigger').last().click()
    await page.getByRole('option', { name: 'Maya Chen' }).click()
    await click('Apply estimate')
    await expect(page.locator('.cap-row').filter({ hasText: 'Move recurring payments' })).toContainText(
      'Maya Chen',
    )
    await click('Review suggested hours for Tune queue saturation alerts')
    await page.getByLabel('Implementation (h)').fill('6')
    await click('Apply estimate')
    await expect(page.locator('.cap-row').filter({ hasText: 'Tune queue saturation alerts' })).toContainText(
      '7h',
    )
    await click('Estimate Adjust ranking for exact matches')
    await page.getByRole('tab', { name: 'Agent-led' }).click()
    await expect(dialog).toContainText('Capture the ranking baseline')
    await expect(page.getByLabel('Verification (h)')).toHaveValue('1.5')
    await shot('suggestion-mobile')
    await click('Cancel')

    // Complete the item from the saved scenario and plan a similar task.
    const base = 'http://127.0.0.1:5188/api/v1/workspaces/example'
    const api = page.request
    const current = await api.get(base)
    const done = await api.patch(base + '/tasks/pay-routing', {
      headers: { 'If-Match': current.headers().etag },
      data: { status: 'Completed' },
    })
    assert.ok(done.ok(), await done.text())
    const replacement = await api.post(base + '/tasks', {
      headers: { 'If-Match': done.headers().etag },
      data: { title: 'Migrate recurring payments to another provider', projectId: 'migrate', owner: 'leo' },
    })
    assert.ok(replacement.ok(), await replacement.text())
    await page.reload()
    await click('Add work')
    await page.getByRole('option', { name: 'Migrate recurring payments to another provider' }).click()
    await expect(page.getByLabel('Implementation (h)')).toHaveValue('')
    await page.getByRole('tab', { name: 'Agent-led' }).click()
    await expect(page.getByLabel('Preparation (h)')).toHaveValue('1')
    await expect(page.getByLabel('Agent runtime (h)')).toHaveValue('4')
    await expect(page.getByLabel('Verification (h)')).toHaveValue('3')
    await expect(dialog).toContainText('Move recurring payments to the new provider')
    await page.getByLabel('Verification (h)').fill('2.5')
    await click('Apply estimate')
    await click('Save scenario')
    await page.getByLabel('Scenario name').fill('Adjusted sprint')
    await click('Save copy')
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await click('Estimate Migrate recurring payments to another provider')
    await expect(page.getByLabel('Verification (h)')).toHaveValue('2.5')
    await expect(page.getByLabel('Implementation (h)')).toHaveValue('')
    await click('Cancel')
    await page.goto('http://127.0.0.1:5297/?role=em#/capacity')
    await expect(page.getByText('Add team member')).toBeVisible()
    await expect(page.getByText('Example sprint')).toHaveCount(0)
    await expect(page.getByText('Launch', { exact: true })).toHaveCount(0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.httpServer.close()
  }
})
