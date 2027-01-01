import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { scenarioSample } from './scenario-fixture.mjs'
import { isolatedWorkspace } from './rest-fixture.mjs'
const today = dateKey(new Date())
const base = 'http://127.0.0.1:5298/'
const api = base + 'api/v1/workspaces/personal'
await isolatedWorkspace(async () => {
  const server = await preview({
    configFile: false,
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' })
  try {
    const items = scenarioSample(today)
    const seed = await page.request.post(api + '/imports', {
      headers: { 'If-Match': '"0"' },
      data: { items, descriptions: {} },
    })
    assert.equal(seed.status(), 200)
    const read = async () => (await (await page.request.get(api)).json()).data
    const writes = [],
      errors = []
    page.on('request', (r) => {
      if (r.method() !== 'GET') writes.push(r.url())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(4500)
    await page.goto(base + '?role=em#/home')
    const dialog = page.getByRole('dialog')
    const button = (name) => dialog.getByRole('button', { name })
    const open = async () => page.getByRole('button', { name: 'What if', exact: true }).click()
    const toggle = async (name, option) => {
      await button(name).click()
      await page.getByRole('option', { name: option }).click()
      await page.keyboard.press('Escape')
    }
    await open()
    await expect(dialog).toContainText('7 days late')
    await toggle(/Defer tasks/, 'Migration batch 1')
    await expect(dialog).toContainText('4 days late')
    await button('+7 days').click()
    await expect(dialog).toContainText('On time')
    await toggle(/Add dependencies/, 'Store launch')
    await expect(dialog).toContainText('Circular dependency')
    await expect(button('Review changes')).toBeDisabled()
    await toggle(/Add dependencies/, 'Store launch')
    await toggle(/Add dependencies/, 'Ledger upgrade')
    await expect(dialog).toContainText('5 days late')
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 860 })
      if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/sim-' + width + '.png' })
      assert.ok(
        await dialog.evaluate((d) =>
          [d, ...d.querySelectorAll('.ds-modal-content,.wi-grid,.wi-fields,.ds-modal-footer')].every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
        ),
        'overflow ' + width,
      )
    }
    await button('Review changes').click()
    await expect(dialog).toContainText('clear start and due dates')
    await button('Back').click()
    await button('Cancel').click()
    assert.equal(writes.length, 0)
    await page.setViewportSize({ width: 1220, height: 820 })
    await open()
    await toggle(/Defer tasks/, 'Migration batch 1')
    await toggle(/Add dependencies/, 'Ledger upgrade')
    await button('+7 days').click()
    await button('Review changes').click()
    assert.equal(writes.length, 0)
    await button('Approve & apply').click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(writes, [api + '/delivery-scenarios'])
    const saved = await read()
    assert.equal(saved.items.find((r) => r.id === 'rollout').target, moveDay(today, 13))
    assert.equal(saved.items.find((r) => r.id === 'work0').status, 'Backlog')
    assert.ok(saved.items.some((r) => r.sourceId === 'ledger'))
    await page
      .getByRole('region', { name: 'Daily briefing' })
      .getByRole('link', { name: 'Action history' })
      .click()
    const history = page.getByRole('region', { name: 'Action history' })
    await expect(history).toContainText('Plan updated')
    await history.getByRole('button', { name: 'Undo', exact: true }).click()
    await button('Confirm undo').click()
    await expect(history).toContainText('Undone')
    const original = await read()
    assert.equal(original.items.length, items.length)
    assert.equal(original.items.find((r) => r.id === 'rollout').target, moveDay(today, 6))
    assert.equal(original.items.find((r) => r.id === 'work0').target, moveDay(today, 5))
    assert.deepEqual(errors, [])
    console.log(
      'Brave desktop + mobile: combined scenario, cycle, cancel, atomic approval, history, undo passed',
    )
  } catch (e) {
    await page.screenshot({ path: '/tmp/span-sim-error.png' })
    throw e
  } finally {
    await browser.close()
    await server.close()
  }
})
