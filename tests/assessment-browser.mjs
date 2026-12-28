import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const root = 'http://127.0.0.1:5188/api/v1/workspaces/personal'
  const saved = await fetch(root + '/people', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'If-Match': '"0"' },
    body: JSON.stringify({ id: 'engineer', title: 'Test Engineer', body: 'Private workspace' }),
  })
  assert.equal(saved.status, 201)
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  const server = await createServer({
    server: {
      host: '127.0.0.1',
      port: 5289,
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
  try {
    await server.listen()
    const manager = await browser.newPage({ viewport: { width: 1440, height: 980 } })
    const engineer = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
    for (const page of [manager, engineer]) {
      page.setDefaultTimeout(7000)
      page.on('pageerror', (error) => console.error(error.message))
    }
    const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
    try {
      await manager.goto('http://127.0.0.1:5289/#/team/engineer?tab=growth')
      await click(manager, 'Request self-assessment')
      await click(manager, 'Create link')
      const link = await manager.locator('input[type=url]').inputValue()
      await click(manager, 'Done')
      await engineer.goto(link)
      const logo = engineer.getByRole('img', { name: 'Span' })
      await logo.waitFor()
      await logo.evaluate((img) => img.decode())
      assert.equal(await logo.evaluate((img) => img.naturalWidth), 64)
      await engineer.getByRole('tab', { name: '4 · Staff' }).click()
      assert.equal(await engineer.getByText('Manager rating').count(), 0)
      assert.equal(await engineer.getByText('Private workspace').count(), 0)
      await engineer.locator('textarea').fill('Simplified checkout for two teams.')
      assert(await engineer.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (process.env.SPAN_QA_DIR)
        await engineer.screenshot({ path: process.env.SPAN_QA_DIR + '/mobile.png', fullPage: true })
      await engineer.setViewportSize({ width: 1280, height: 900 })
      await engineer.getByRole('button', { name: /Operational excellence/ }).click()
      if (process.env.SPAN_QA_DIR)
        await engineer.screenshot({ path: process.env.SPAN_QA_DIR + '/form.png', fullPage: true })
      await click(engineer, 'Review answers')
      await click(engineer, 'Submit assessment')
      await engineer.getByText('Assessment submitted').waitFor()
      await engineer.goto(link)
      await engineer.getByText(/already used/).waitFor()
      await click(manager, 'Refresh requests')
      await manager.getByText('Self-assessment submitted').waitFor()
      await click(manager, 'Rate independently')
      assert.equal(await manager.getByRole('tablist', { name: 'Self-assessment' }).count(), 0)
      assert.equal(await manager.getByText('Simplified checkout for two teams.').count(), 0)
      await manager.getByRole('button', { name: 'Target level' }).click()
      await manager.getByText('3 · Senior', { exact: true }).first().click()
      await manager.getByRole('tab', { name: '3 · Senior' }).click()
      await manager.locator('dialog textarea').fill('Manager observation')
      await click(manager, 'Save assessment')
      await click(manager, 'Compare ratings')
      await manager.getByText('Self-assessment imported').first().waitFor()
      await manager.locator('.request-row').waitFor({ state: 'hidden' })
      await click(manager, 'View evidence')
      await manager.getByText(/Simplified checkout for two teams/).waitFor()
      const { data } = await (await fetch(root)).json()
      assert.deepEqual(data.items[0].skillReviews[0].ratings.technical, {
        self: 4,
        selfNote: 'Simplified checkout for two teams.',
        manager: 3,
        note: 'Manager observation',
      })
      if (process.env.SPAN_QA_DIR)
        await manager.screenshot({ path: process.env.SPAN_QA_DIR + '/manager.png', fullPage: true })
      // Simulate a hosted relay and Gmail authorization without contacting any provider.
      const synthetic = 'https://assess.example.org/#' + 'a'.repeat(64)
      const hosted = {
        id: 'f'.repeat(32),
        link: synthetic,
        quarter: '2026-Q2',
        local: false,
        expires: 1800000000,
      }
      await manager.route('**/assessment-requests/engineer', (route) =>
        route.fulfill({ json: route.request().method() === 'GET' ? { local: false, requests: [] } : hosted }),
      )
      let delivery
      await manager.route('**/outbound/engineer', (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({
            headers: { ETag: '"2"' },
            json: {
              version: 0,
              gmail: 'manager@example.org',
              jobs: delivery ? [{ id: 'job', phase: 'sent', target: delivery.target }] : [],
            },
          })
        delivery = route.request().postDataJSON()
        return route.fulfill({ json: { id: 'job', url: '' } })
      })
      await manager.reload()
      await click(manager, 'Request self-assessment')
      await manager.locator('dialog input[type=email]').fill('engineer@example.org')
      await click(manager, 'Create link')
      await click(manager, 'Authorize & send')
      await manager.getByText('Invitation sent to engineer@example.org').waitFor()
      assert.equal(delivery.target, 'send:manager@example.org:engineer@example.org')
      assert.equal(delivery.confirmSend, 'engineer@example.org')
      assert(delivery.preview.description.includes(synthetic))
      assert(!JSON.stringify(delivery).includes('Manager observation'))
      console.log(
        'Passed independent assessment, logo, one-time link, comparison and simulated Gmail delivery',
      )
    } catch (e) {
      console.log(
        (await manager.locator('body').innerText()).slice(-900),
        (await engineer.locator('body').innerText()).slice(-600),
      )
      throw e
    }
  } finally {
    await browser.close()
    await server.close()
  }
})
