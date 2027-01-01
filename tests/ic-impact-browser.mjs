import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

const api = 'http://127.0.0.1:5188/api/v1/workspaces/'
const site = 'http://127.0.0.1:5293/'
await isolatedWorkspace(async (restart) => {
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5293,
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
  const page = await browser.newPage({ viewport: { width: 1360, height: 875 } })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const tab = (name) => page.locator('.impact-tabs').getByText(name, { exact: true }).click()
  const shot = async (name) => {
    if (process.env.SPAN_QA_DIR)
      await page.screenshot({
        path: process.env.SPAN_QA_DIR + '/' + name + '.png',
        animations: 'disabled',
        fullPage: true,
      })
  }
  const rows = async () => await (await fetch(api + 'ic-example/impact-entries')).json()
  try {
    await page.goto(site + '?example&role=ic#/home')
    const progress = page.locator('a.navlink[href="#/impact"]')
    await expect(progress).toHaveText('My progress')
    // A preview can return the workspace snapshot with a valid ETag for an unknown route.
    await page.route(
      '**/ic-example/impact-entries',
      async (route) => {
        const response = await route.fetch({ url: api + 'ic-example' })
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    await progress.click()
    await expect(page.locator('.impact [role="alert"]')).toContainText('Could not load journal entries')
    await button('Retry').click()
    await expect(page.getByRole('heading', { name: 'Work journal' })).toBeVisible()
    await expect(button('New entry')).toBeVisible()
    await shot('journal')
    await tab('Growth')
    await button('New goal').click()
    await page.getByLabel('Skill or goal').fill('Query optimization')
    await page.getByLabel('Private feedback').fill('Keep this feedback private')
    await button('Save growth goal').click()
    await expect(button('Edit goal')).toBeVisible()
    await tab('Journal')
    await button('Save evidence for Add query timing logs').click()
    await page.getByLabel('Contribution and measurable outcome').fill('Cut p95 by 20 ms')
    await page.locator('.impact-form').getByText('No goal').click()
    await page.getByRole('option', { name: 'Query optimization' }).click()
    await shot('editor')
    await button('Save journal entry').click()
    await expect(page.getByText('Cut p95 by 20 ms')).toBeVisible()
    await expect(button('Save evidence for Add query timing logs')).toHaveCount(0)
    await shot('saved')
    await tab('Growth')
    await expect(page.getByText(/Evidence · 1/)).toBeVisible()
    await tab('Self-assessment')
    await button('Choose outcomes and goals').click()
    await page.locator('label').filter({ hasText: 'Query optimization' }).click()
    await button('Draft assessment').click()
    const text = await page.locator('.impact-form textarea').inputValue()
    assert.match(text, /Cut p95 by 20 ms/)
    assert.doesNotMatch(text, /Keep this feedback private|Query optimization/)
    await button('Save self-assessment').click()
    await expect(button('Open assessment')).toBeVisible()
    await tab('Focus')
    await page
      .getByRole('button', { name: /^Log focus / })
      .first()
      .click()
    await page.getByLabel('Actual minutes').fill('50')
    await page.getByLabel('Planned minutes').fill('60')
    await page.getByLabel('Interruptions', { exact: true }).fill('2')
    await button('Save focus log').click()
    await expect(page.getByText('50m focused')).toBeVisible()
    await shot('focus')
    await page.setViewportSize({ width: 375, height: 812 })
    await shot('mobile')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await tab('Journal')
    await expect(page.getByText('Cut p95 by 20 ms')).toBeVisible()
    await shot('small-journal')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.goto('about:blank')
    await restart()
    const all = await rows()
    assert.equal(all.length, 4)
    const snapshot = await (await fetch(api + 'ic-example')).json()
    assert.doesNotMatch(JSON.stringify(snapshot), /Keep this feedback private|Cut p95/)
    assert.equal((await fetch(api + 'personal/impact-entries')).status, 404)
    assert.equal((await fetch(api + 'example/impact-entries')).status, 404)
    assert.deepEqual(await (await fetch(api + 'ic/impact-entries')).json(), [])
    const patch = (revision, entry) =>
      fetch(api + 'ic-example/impact-entries/' + entry.id, {
        method: 'PUT',
        headers: { 'If-Match': '"' + revision + '"', 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      })
    assert.equal((await patch(0, all[0])).status, 412)
    assert.equal((await patch(snapshot.revision, { ...all[0], unknown: true })).status, 422)
    assert.deepEqual(await rows(), all)
    await page.goto(site + '?example&role=ic#/impact?view=focus')
    await expect(page.getByText('50m focused')).toBeVisible()
    assert.deepEqual(errors, [])
    console.log('IC journal, growth, assessment, focus, privacy, revision checks and restart passed')
  } catch (e) {
    console.log(errors, (await page.locator('body').innerText()).slice(-450))
    await shot('error')
    throw e
  } finally {
    await browser.close()
    await server.close()
  }
})
