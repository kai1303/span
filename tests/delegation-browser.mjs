import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5299,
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
    const url = 'http://127.0.0.1:5299/?example&role=em#/delegation'
    const existing = exampleData()
    existing.items = existing.items.filter((r) => r.kind !== 'delegation')
    const seed = await page.request.post('http://127.0.0.1:5188/api/v1/workspaces/example/imports', {
      headers: { 'If-Match': '"0"' },
      data: existing,
    })
    assert.equal(seed.status(), 200)
    await page.goto(url)
    await click('Load example responsibilities')
    const tab = (name) => page.getByRole('tab', { name: new RegExp('^' + name + ' ') })
    const option = (name) => page.getByRole('option', { name, exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(tab('Active')).toBeVisible()
    await shot('delegation')
    await tab('Retained').click()
    await click('Hand off Incident triage')
    await expect(dialog).toContainText('Example sprint')
    await expect(dialog.getByRole('button', { name: 'Confirm handoff' })).toBeDisabled()
    await expect(dialog.locator('.dg-choice')).toHaveCount(2)
    await dialog.getByRole('button', { name: /Maya Chen/ }).click()
    await dialog.getByLabel('Handoff note').fill('Lead the first drill on Friday.')
    await shot('handoff')
    await click('Confirm handoff')
    await expect(dialog).toHaveCount(0)
    await expect(tab('Retained')).toHaveAccessibleName('Retained 1')
    await page.reload()
    const triage = page.locator('.dg-row').filter({ hasText: 'Incident triage' })
    await expect(triage).toContainText('Maya Chen')
    await expect(triage).toContainText('Review required')
    await triage.locator('.dg-title').click()
    await expect(triage).toContainText('Me → Maya Chen')
    await expect(triage).toContainText('Lead the first drill on Friday.')
    await triage.getByRole('button', { name: 'Hand off', exact: true }).click()
    await expect(dialog.locator('.dg-choice')).toHaveCount(1)
    await expect(dialog.locator('.dg-choice')).toContainText('Leo Tran')
    await click('Cancel')
    await tab('Review due').click()
    await click('Review Release management')
    await page.getByLabel('Review notes').fill('Hand over the checklist')
    await shot('delegation-review')
    await click('Save review')
    await expect(dialog).toHaveCount(0)
    await expect(tab('Review due')).toHaveAccessibleName('Review due 0')
    await tab('Active').click()
    const release = page.locator('.dg-row').filter({ hasText: 'Release management' })
    await release.locator('.dg-title').click()
    await expect(release).toContainText('Hand over the checklist')
    await release.getByRole('button', { name: 'Create growth goal' }).click()
    await expect(dialog.getByLabel('Title', { exact: true })).toHaveValue('Release management')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByLabel('Search responsibilities').fill('Production readiness')
    await expect(page.locator('.dg-row')).toHaveCount(1)
    await page.getByLabel('Search responsibilities').fill('')
    await click('Capacity planning')
    await expect(page.getByText('Delegation · Production readiness · Maya Chen')).toBeVisible()
    await page.goto(url)
    await click('New responsibility')
    await dialog.getByLabel('Title', { exact: true }).fill('Own staging deploys')
    await dialog.getByRole('button', { name: /Accountable/ }).click()
    await option('Maya Chen')
    await dialog.getByRole('button', { name: /Execution/ }).click()
    await option('Agent-led')
    await dialog.getByRole('button', { name: /Autonomy/ }).click()
    await option('Independent')
    await dialog.getByRole('button', { name: /Next step/ }).click()
    await option('Ready for more')
    await shot('delegation-create')
    await click('Create delegation')
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await tab('Opportunities').click()
    const row = page.locator('.dg-row').filter({ hasText: 'Own staging deploys' })
    await expect(row).toContainText('Maya Chen')
    await expect(row).toContainText('Independent')
    await expect(row).toContainText('Agent-led')
    await row.getByRole('button', { name: 'Review Own staging deploys' }).click()
    await page.getByRole('tab', { name: 'Complete', exact: true }).click()
    await click('Save review')
    await expect(dialog).toHaveCount(0)
    await tab('Closed').click()
    await expect(row).toBeVisible()
    await click('Reopen Own staging deploys')
    await click('Save review')
    await expect(dialog).toHaveCount(0)
    await tab('Active').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await shot('delegation-mobile')
    await click('Hand off Weekly delivery report')
    await dialog.getByRole('button', { name: /Leo Tran/ }).click()
    const choices = dialog.locator('.dg-choices')
    assert.ok(await choices.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    await shot('handoff-mobile')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Cancel')
    await expect(dialog).toHaveCount(0)
    assert.ok(await page.locator('.dg').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.goto(url.replace('delegation', 'team/maya?tab=one-on-ones'))
    await expect(page.getByRole('button', { name: 'Add to agenda: Own staging deploys' })).toBeVisible()
    await page.goto('http://127.0.0.1:5299/?role=em#/delegation')
    await expect(page.getByText('Track your first responsibility')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Load example responsibilities' })).toHaveCount(0)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.httpServer.close()
  }
})
