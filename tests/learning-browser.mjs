import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { deliverySample } from './forecast-fixture.mjs'
import { item } from './graph-retrieval-fixture.mjs'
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
    const items = [
      item('risk', 'vendor', 'Vendor delay', { health: 'High', target: moveDay(today, -2) }),
      ...deliverySample(today),
    ]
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

    const panel = page.getByRole('region', { name: 'Daily briefing' })
    const profile = () => page.goto(base + '?role=em#/profile')
    const home = () => page.goto(base + '?role=em#/home')
    const history = page.getByRole('region', { name: 'Action history' })
    const summary = page.getByRole('region', { name: 'Personalization & accuracy' })
    const risk = panel.getByRole('button', { name: /Risk Vendor delay/ })
    const review = () => panel.getByRole('button', { name: 'Review action', exact: true }).click()
    const capture = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({ path: process.env.CAPTURE + '/learn-' + name + '.png' })
    }
    await risk.click()
    const why = panel.getByRole('button', { name: 'Why this action?' })
    await why.click()
    await expect(panel).toContainText('No similar decisions yet')
    await expect(panel).toContainText('The risk is still open.')
    await capture('why')
    await review()
    await button('Cancel').click()
    assert.equal(writes.length, 0)
    await review()
    await page.setViewportSize({ width: 360, height: 720 })
    await capture('review')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await button('Reject suggestion').click()
    await expect(dialog).toHaveCount(0)
    await expect(panel).toContainText('You rejected the previous suggestion.')
    await expect(panel).toContainText('Reserve 15 minutes')
    await expect(panel).toContainText('Rejected for this finding')
    assert.deepEqual(writes, [api + '/recommendation-rejections'])
    const saved = await read()
    assert.deepEqual(new Set(saved.items), new Set(items))
    assert.equal(saved.actions[0].field, 'rejected')
    await page.setViewportSize({ width: 1280, height: 860 })
    await page.reload()
    await risk.click()
    await expect(panel).toContainText('You rejected the previous suggestion.')
    await profile()
    await expect(dialog).toHaveCount(0)
    await expect(summary).toContainText('1 decision')
    await expect(summary).toContainText('1 rejected')
    await home()
    await panel.getByRole('link', { name: 'Action history' }).click()
    await expect(history).toContainText('Rejected')
    await expect(dialog).toHaveCount(0)
    await capture('history')
    await history.getByRole('button', { name: 'Undo', exact: true }).click()
    await button('Confirm undo').click()
    await expect(history).toContainText('Undone')
    await profile()
    await expect(summary).toContainText('0 decisions')
    await home()
    await risk.click()
    await expect(panel).not.toContainText('You rejected')
    await review()
    await expect(dialog).toContainText('Current date')
    assert.deepEqual(writes, [api + '/recommendation-rejections', api + '/action-reversals'])
    assert.deepEqual(new Set((await read()).items), new Set(items))
    // Supply aggregate history only. Real worker persistence is covered by background-outcomes.mjs.
    let radius = 3
    await page.route(api + '/action-outcomes', (route) =>
      route.fulfill({
        json: {
          checkedAt: Date.now(),
          calibration: {
            days: 2,
            baselineError: 4,
            adjustedError: 2,
            samples: 12,
            tracked: 1,
            accuracy: {
              count: 12,
              meanAbsoluteDays: 2.4,
              withinTwoDays: 7,
              ranges: 2,
              inside: 1,
              radiusDays: radius,
            },
          },
        },
      }),
    )
    await profile()
    await expect(summary).toContainText('2.4 days')
    await expect(summary).toContainText('7 of 12')
    await expect(summary).toContainText('1 of 2')
    await capture('accuracy')
    await home()
    await expect(panel.getByRole('button', { name: /Risk Checkout migration/ })).toBeVisible()
    await panel.getByRole('button', { name: /Risk Checkout migration/ }).click()
    await expect(panel).toContainText(
      'Historical range · ' + moveDay(today, 12) + ' to ' + moveDay(today, 18),
    )
    await page.getByRole('button', { name: 'What if', exact: true }).click()
    await expect(dialog).toContainText('Historical range')
    await button('+7 days').click()
    await page.setViewportSize({ width: 360, height: 780 })
    await capture('range')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await button('Review changes').click()
    radius = 5
    await button('Approve & apply').click()
    await expect(dialog).toContainText('The delivery estimate changed')
    assert.equal(writes.length, 2)
    assert.deepEqual(errors, [])
    console.log('Brave desktop + mobile passed cancellation, rejection, ranking, reload, history and undo')
  } catch (e) {
    await page.screenshot({ path: '/tmp/learn-error.png' })
    throw e
  } finally {
    await browser.close()
    await server.close()
  }
})
