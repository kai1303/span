import { mockAgent } from './agent-browser-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { initialPlan } from '../src/domains/people/onboarding/model.ts'
import { newDeparture } from '../src/domains/people/offboarding/model.ts'

await isolatedWorkspace(async () => {
  const target = 'http://127.0.0.1:5188'
  const api = target + '/api/v1/workspaces/example'
  const today = dateKey(new Date())
  const person = (title) => ({ ...draftItem('person'), title })
  const lead = person('Maya Lee')
  const hire = person('Avery Chen')
  const plan = (hire.onboarding = initialPlan())
  plan.start = moveDay(today, 2)
  plan.lists[0][0].owner = lead.id
  const leaving = person('Alex Kim')
  leaving.offboarding = {
    ...newDeparture(),
    lastDay: moveDay(today, 3),
    work: true,
    knowledge: true,
    inventory: true,
    owner: lead.id,
  }
  leaving.systemAccess = initialPlan().lists[1].slice(1, 3)
  const healthy = { ...person('Jordan Li'), onboarding: { ...initialPlan(), start: moveDay(today, 10) } }
  const result = await fetch(api + '/imports', {
    method: 'POST',
    headers: { 'If-Match': '"0"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [lead, hire, leaving, healthy], descriptions: {} }),
  })
  assert.equal(result.status, 200, await result.text())
  const server = await preview({
    build: { outDir: process.env.OB_DIST ?? 'dist' },
    preview: {
      host: '127.0.0.1',
      port: 5309,
      strictPort: true,
      proxy: { '/api': { target, changeOrigin: true, headers: { Origin: target } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const remote = []
    await page.route('**/answers', (route) => {
      remote.push(route.request().url())
      return route.abort()
    })
    const base = 'http://127.0.0.1:5309/?example&role=em#/'
    const button = (name) => page.getByRole('button', { name, exact: true })
    const scan = page.getByRole('group', { name: 'Journey status scan' }).last()
    const shot = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
    }
    await mockAgent(page)
    await page.goto(base + 'onboarding')
    await button('Scan status').click()
    await expect(scan).toContainText('1 overdue · 1 blocked')
    await expect(scan).toContainText('Maya Lee')
    await expect(scan).toContainText('Removal is unverified')
    await expect(scan).not.toContainText('Jordan Li')
    await expect(scan).toContainText('3 days overdue')
    await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
    await page.mouse.move(1, 1)
    await shot('journey-scan')
    await scan.getByRole('button', { name: 'Show all 3 plans' }).click()
    await expect(scan).toContainText('Jordan Li')
    await scan.getByRole('link', { name: 'Open offboarding for Alex Kim' }).click()
    await expect(page.getByRole('dialog', { name: 'Alex Kim' })).toBeVisible()
    await button('Cancel').click()
    await page.reload()
    if (!(await button('Close chat').isVisible())) await button('Agent').click()
    await button('Chat history').click()
    await page.getByRole('dialog', { name: 'Chat history' }).getByRole('button', { name: 'New chat', exact: true }).click()
    await button('Scan onboarding and offboarding').click()
    await button('Send message').click()
    await expect(scan).toContainText('1 overdue · 1 blocked')
    const input = page.getByRole('textbox', { name: 'Message', exact: true })
    await input.fill("What's overdue or blocked in offboarding?")
    await button('Send message').click()
    await expect(scan).toContainText('Alex Kim')
    await expect(scan).not.toContainText('Avery Chen')
    await scan.getByRole('button', { name: 'Show 1 more' }).click()
    await expect(scan).toContainText('GitHub')
    await page.reload()
    await page.setViewportSize({ width: 390, height: 844 })
    await button('Scan status').click()
    await expect(scan).toContainText('1 overdue · 1 blocked')
    assert.ok(await scan.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await expect(scan.getByRole('link', { name: 'Open onboarding for Avery Chen' })).toBeInViewport()
    await shot('journey-scan-mobile')
    await scan.getByRole('link', { name: 'Open onboarding for Avery Chen' }).click()
    await expect(page.getByRole('dialog', { name: 'Avery Chen' })).toBeVisible()
    assert.deepEqual(remote, [])
    assert.deepEqual(errors, [])
    assert.equal((await fetch(api)).headers.get('etag'), result.headers.get('etag'))
  } finally {
    await browser.close()
    await server.close()
  }
})
