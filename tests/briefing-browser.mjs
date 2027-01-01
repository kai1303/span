import { mockChat } from './agent-browser-fixture.mjs'
import assert from 'node:assert/strict'
import { deliverySample } from './forecast-fixture.mjs'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
const today = dateKey(new Date())
const data = {
  ...exampleData(),
  items: [
    item('person', 'a', 'Maya Chen'),
    item('person', 'b', 'Leo Tran'),
    item('project', 'p', 'Checkout rollout', { owner: 'b' }),
    item('risk', 'r', 'Vendor certification delayed', { projectId: 'p', health: 'Critical' }),
    item('commitment', 'c', 'Send the migration plan', { owner: 'b', target: moveDay(today, 2) }),
    item('commitment', 'next', 'Publish support rota', { target: moveDay(today, 8) }),
    item('commitment', 'd', 'Confirm support coverage', { target: moveDay(today, 5) }),
  ],
}
const choice = (id, object) =>
  proof(id, 'Platform Team', 'team', 'decided to', object, 'decision', {
    pattern: undefined,
    relation: 'decided',
    title: 'Release review',
  })
let claims = [choice('one', 'Enable guest checkout'), choice('two', 'Disable guest checkout')]
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5292, strictPort: true },
})
const b = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await b.newPage({ viewport: { width: 1366, height: 844 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const errors = []
  let unavailable = false
  let setup
  let sent
  let revision = 1
  await page.addInitScript(() => localStorage.setItem('workspace.default-agent.v1', 'codex'))
  page.on('pageerror', (err) => {
    console.log(err.stack)
    errors.push(err.message)
  })
  await page.route('**/api/**', (r) => {
    const url = r.request().url()
    if (url.endsWith('/tech-blogs'))
      return r.fulfill({ json: { version: 1, syncing: false, posts: {}, sources: [] } })
    if (url.endsWith('/answers')) {
      sent = r.request().postDataJSON()
      return r.fulfill({
        contentType: 'application/x-ndjson',
        body: '{"text":"Briefing checked."}\n{"done":true}\n',
      })
    }
    if (r.request().method() !== 'GET') errors.push(r.request().method())
    if (setup && url.endsWith('/ai-sync')) return r.fulfill({ json: { knowledge: setup } })
    if (url.endsWith('/knowledge/timeline'))
      return r.fulfill({ json: claims, status: unavailable ? 503 : 200 })
    if (url.endsWith('/ownership-changes'))
      return r.fulfill({ json: [{ id: 'p', at: Date.now(), before: 'a', after: 'b' }] })
    if (url.includes('/activity?offset=')) {
      // A write between the workspace and activity reads should recover automatically.
      revision = 2
      return r.fulfill({ json: { entries: [], more: false }, headers: { ETag: '"2"' } })
    }
    if (url.endsWith('/activity') || url.endsWith('/events')) return r.fulfill({ json: [] })
    return r.fulfill({ json: { revision, data }, headers: { ETag: JSON.stringify(String(revision)) } })
  })
  await mockChat(page)
  await page.clock.install({ time: new Date(today + 'T23:59:40') })
  await page.goto('http://127.0.0.1:5292/?role=em#/home')
  const panel = page.getByRole('region', { name: 'Daily briefing' })
  const article = panel.locator('article')
  await expect(article).toHaveCount(5)
  await expect(panel.getByRole('heading', { name: 'Your priorities' })).toBeVisible()
  await expect(panel).toContainText('Maya Chen → Leo Tran')
  const decision = panel.locator('.mg-main').getByRole('button', { name: /Enable guest checkout/ })
  await decision.click()
  await expect(panel.getByRole('link', { name: /Release review/ })).toHaveCount(2)
  for (const width of [1366, 944, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/brief-' + width + '.png' })
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'overflow ' + width)
  }
  await page.setViewportSize({ width: 1366, height: 844 })
  await expect(panel.getByRole('button', { name: /Show all/ })).toHaveCount(0)
  unavailable = true
  await panel.getByRole('button', { name: 'Refresh briefing' }).click()
  await expect(panel).toContainText('Briefing incomplete')
  await expect(decision).toHaveCount(0)
  unavailable = false
  await panel.getByRole('button', { name: 'Retry' }).click()
  await expect(decision).toHaveCount(1)
  claims = []
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(decision).toHaveCount(0)
  // Enter the seven-day window at local midnight without navigating or reloading.
  await expect(panel).not.toContainText('Publish support rota')
  await page.clock.fastForward(31000)
  await expect(panel).toContainText('Publish support rota')
  await panel.getByRole('button', { name: /Risk Vendor/ }).click()
  await article.getByRole('button', { name: 'Vendor certification delayed', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'RISK-R' }).getByRole('textbox', { name: 'Title' }),
  ).toHaveValue('Vendor certification delayed')
  // Re-open the briefing directly and withdraw a citation before chat sends.
  claims = [choice('one', 'Enable guest checkout'), choice('two', 'Disable guest checkout')]
  await page.goto('http://127.0.0.1:5292/?role=em#/inbox/%40briefing')
  await expect(decision).toBeVisible()
  await panel.getByRole('button', { name: 'Ask about daily briefing' }).click()
  claims = []
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  await expect.poll(() => sent?.context?.currentView?.layout).toBe('Daily briefing')
  assert.equal(sent.context.summary.counts.Decision, 0)
  assert.equal(sent.context.summary.counts.Risk, 1)
  assert.doesNotMatch(JSON.stringify(sent), /guest checkout/)
  const tomorrow = moveDay(today, 1)
  data.items = [
    ...deliverySample(tomorrow),
    item('commitment', 'handover', 'Publish migration guide', {
      projectId: 'rollout',
      target: moveDay(tomorrow, 9),
    }),
  ]
  await page.goto('http://127.0.0.1:5292/?role=em#/home')
  await page.reload()
  await panel.getByRole('button', { name: /Checkout migration.*Forecast/ }).click()
  await expect(panel).toContainText('7 days late')
  await expect(panel).toContainText(moveDay(tomorrow, 13))
  await expect(panel).toContainText('defer 2 tasks')
  await expect(panel).toContainText('Due before the projected finish')
  await expect(panel.locator('.eb-detail')).not.toContainText('Migration batch')
  for (const width of [1366, 944, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    if (process.env.CAPTURE)
      await panel.screenshot({ path: process.env.CAPTURE + '/forecast-' + width + '.png' })
    assert.ok(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'forecast overflow ' + width,
    )
  }
  await panel.getByRole('button', { name: 'Review action', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Review action' })).toContainText('Delivery review')
  await page.keyboard.press('Escape')
  data.items = []
  setup = {
    selection: { allDocuments: true, waiting: ['slack', 'googlemeet'], sources: [], documents: [] },
    claims: [],
    next: Math.floor(Date.now() / 1000) + 2400,
    available: [],
  }
  await page.reload()
  await expect(panel.getByRole('button', { name: /^(Sources|Learning|How briefing works)/ })).toHaveCount(0)
  await expect(panel.getByRole('link', { name: 'Connect 2 sources' })).toHaveAttribute(
    'href',
    '#/integrations',
  )
  for (const width of [1280, 944, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'setup overflow ' + width)
  }
  setup.last = { error: 'sync failed' }
  await panel.getByRole('button', { name: 'Refresh briefing' }).click()
  await expect(panel.getByRole('link', { name: 'Review knowledge sources' })).toHaveAttribute(
    'href',
    '#/knowledge?view=review',
  )
  await panel.getByRole('link', { name: 'Action history' }).click()
  const history = page.getByRole('region', { name: 'Action history' })
  await expect(page).toHaveURL(/#\/action-history$/)
  await expect(history).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(history).not.toContainText('Personalization & accuracy')
  await expect(history).toContainText('No actions yet')
  await expect(history).not.toContainText('Check outcomes')
  await expect(history.getByRole('button', { name: 'Refresh' })).toHaveCount(0)
  await page.reload()
  await expect(history).toBeVisible()
  await page.goBack()
  await expect(panel).toBeVisible()
  assert.deepEqual(errors, [])
  console.log(
    'Daily briefing, source citations, removal, failure, retry, record links and 4 viewport sizes passed in Brave.',
  )
} finally {
  await b.close()
  await server.close()
}
