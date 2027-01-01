import { mockChat } from './agent-browser-fixture.mjs'
// Run after npm run build. The simulated incident stays in this browser fixture.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { paymentDrill } from '../src/domains/operations/sampleInfrastructure.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'

const data = exampleData('2026-12-26')
const [guide, incident] = paymentDrill(new Date('2026-12-26T09:40').getTime())
data.items.push(guide, incident)
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5358, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 912, height: 854 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.stack))
  await page.route('**/api/**', (r) =>
    r.fulfill({ json: r.request().url().endsWith('/example') ? { revision: 1, data } : [] }),
  )
  const questions = []
  await page.route('**/answers', (r) => {
    questions.push(r.request().postDataJSON())
    return r.fulfill({
      contentType: 'application/x-ndjson',
      body: '{"text":"Checked graph context"}\n{"done":true}\n',
    })
  })
  await mockChat(page)
  await page.goto(server.resolvedUrls.local[0] + '?example&role=em#/incidents/' + incident.id)
  await page.getByRole('link', { name: 'View on graph' }).click()
  const highlights = page.locator('.ds-radial-point[data-tinted]')
  await expect(highlights).toHaveCount(5)
  const causeModal = page.getByRole('dialog', { name: 'Suspected root cause' })
  const assertCause = async (name) => {
    await expect(causeModal.locator('h2')).toHaveText(name)
    await expect(causeModal).toContainText('37 error logs')
    await expect(causeModal).toContainText('8 sampled spans')
    await expect(causeModal).toContainText('DB instance storage-full')
    await expect(causeModal.getByRole('link', { name: guide.title })).toHaveAttribute(
      'href',
      '#/documents/' + guide.id,
    )
    await expect(causeModal).toContainText('Compare free storage on ledger-primary')
    await expect(causeModal).toContainText('Ask Finance to approve a storage increase')
    await expect(causeModal).toContainText('Confirm ledger writes succeed')
  }
  const redLinks = page.locator('.ds-radial-links path[stroke="var(--negative)"][data-traced]')
  await expect(redLinks).toHaveCount(4)
  const layout = () =>
    page
      .locator('.ds-radial-point')
      .evaluateAll((nodes) => nodes.map((n) => [n.dataset.node, n.style.transform]))
  const original = await layout()
  const canvas = page.locator('.ds-radial-canvas')
  const frame = await canvas.boundingBox()
  if (process.env.CAPTURE) await page.screenshot({ path: join(process.env.CAPTURE, 'incident-graph.png') })
  const labels = page.locator('[data-ring-label] text')
  await expect(labels).toHaveCount(5)
  const visibleNames = await labels.evaluateAll((nodes) =>
    nodes.map((el) => [...el.querySelectorAll('tspan')].map((line) => line.textContent).join(' ')),
  )
  assert.deepEqual(
    visibleNames.sort(),
    ['Checkout API', 'Ledger', 'Payment gateway', 'RDS · ledger-primary', incident.title].sort(),
  )
  const hint = page.locator('.ds-radial-hint[role=tooltip]')
  for (const width of [390, 709, 863, 1440, 912]) {
    await page.setViewportSize({ width, height: 854 })
    await expect
      .poll(async () => {
        const area = await canvas.boundingBox()
        const boxes = await Promise.all((await labels.all()).map((label) => label.boundingBox()))
        return (
          boxes.length === 5 &&
          boxes.every(
            (b, i) =>
              b &&
              b.x >= area.x &&
              b.x + b.width <= area.x + area.width &&
              b.y >= area.y &&
              b.y + b.height <= area.y + area.height &&
              boxes
                .slice(0, i)
                .every(
                  (a) =>
                    a.x + a.width <= b.x ||
                    b.x + b.width <= a.x ||
                    a.y + a.height <= b.y ||
                    b.y + b.height <= a.y,
                ),
          )
        )
      })
      .toBe(true)
    if (width === 863 && process.env.CAPTURE)
      await page.screenshot({ path: join(process.env.CAPTURE, 'incident-header.png') })
    if (width === 390 && process.env.CAPTURE)
      await page.screenshot({ path: join(process.env.CAPTURE, 'incident-small.png') })
    const dot = page.locator('[data-node="ops-ledger"]')
    await dot.hover()
    await expect(hint).toContainText('VictoriaLogs')
    const card = await hint.boundingBox()
    const node = await dot.boundingBox()
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= width && card.y + card.height <= 854)
    assert.ok(
      card.x + card.width < node.x ||
        card.x > node.x + node.width ||
        card.y + card.height < node.y ||
        card.y > node.y + node.height,
    )
    await page.mouse.move(1, 1)
    await expect(hint).toHaveCount(0)
  }
  const ledgerName = page.locator('[data-ring-label="ops-ledger"] text')
  await ledgerName.hover()
  await expect(page.locator('[data-highlight="ops-ledger"]')).toBeVisible()
  await expect(page.locator('.kg-incident-context')).toHaveText('Suspected root cause')
  await expect(hint).toContainText('Ledger')
  await expect(hint).toContainText('Suspected root cause')
  await expect(hint).toContainText('VictoriaLogs')
  await expect(hint).toContainText('storage full')
  await expect(hint).toHaveCSS('pointer-events', 'none')
  if (process.env.CAPTURE) await page.screenshot({ path: join(process.env.CAPTURE, 'ledger-hint.png') })
  const menu = page.getByRole('menu', { name: 'Actions for Ledger' })
  const action = (name) => page.getByRole('menuitem', { name, exact: true })
  const ledgerDot = page.locator('[data-node="ops-ledger"]')
  const chatButton = (name) => page.getByRole('button', { name, exact: true })
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await ledgerName.click({ button: 'right' })
  await action('Ask agent').click()
  await expect(message).toContainText('Investigate this node and its connections')
  const attachment = page.locator('.cp-attachment').getByRole('link', { name: /Ledger/ })
  await expect(attachment).toHaveAttribute('href', '#/services/ops-ledger')
  assert.equal(questions.length, 0)
  await expect(highlights).toHaveCount(5)
  assert.deepEqual(await layout(), original)
  const question = 'Which services depend on Ledger?'
  await message.fill(question)
  await attachment.click()
  await expect(page).toHaveURL(/#\/services\/ops-ledger$/)
  await expect(page.getByRole('heading', { name: 'Ledger', exact: true })).toBeVisible()
  await expect(message).toHaveText(question)
  await expect(attachment).toBeVisible()
  if (process.env.CAPTURE) await page.screenshot({ path: join(process.env.CAPTURE, 'ledger-draft.png') })
  assert.equal(questions.length, 0)
  await chatButton('Send message').click()
  await expect(page.getByRole('log')).toContainText('Checked graph context')
  const { graphTrace, currentRecord } = questions[0].context
  assert.equal(currentRecord.title, 'Ledger')
  assert.equal(graphTrace.origin.title, 'Ledger')
  assert.equal(graphTrace.example, true)
  assert.equal(graphTrace.incident.role, 'Suspected root cause')
  assert.ok(graphTrace.incident.signals.some((signal) => signal.source === 'VictoriaLogs'))
  assert.ok(
    graphTrace.path.some((link) => link.from.title === 'Payment gateway' && link.to.title === 'Ledger'),
  )
  assert.ok(graphTrace.path.some((link) => link.relation === 'usesCloudResource'))
  await chatButton('Close chat').click()
  await page.goBack()
  await expect(highlights).toHaveCount(5)
  await ledgerName.click({ button: 'right' })
  await expect(menu).toBeFocused()
  await expect(hint).toHaveCount(0)
  await expect(action('Open record')).toBeVisible()
  await action('Show impact').hover()
  await expect(page.locator('[data-highlight="ops-ledger"]')).toBeVisible()
  await expect(highlights).toHaveCount(5)
  assert.deepEqual(await layout(), original)
  if (process.env.CAPTURE) await page.screenshot({ path: join(process.env.CAPTURE, 'ledger-menu.png') })
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(ledgerDot).toBeFocused()
  await page.keyboard.press('Shift+F10')
  await expect(menu).toBeFocused()
  await expect(action('Focus on node')).toHaveAttribute('data-active', 'true')
  await page.keyboard.press('Enter')
  await expect(ledgerDot).toHaveAttribute('aria-pressed', 'true')
  await ledgerDot.locator('.ds-radial-hit').click({ button: 'right' })
  await action('Clear focus').click()
  await expect(menu).toBeHidden()
  await expect(ledgerDot).toHaveAttribute('aria-pressed', 'false')
  await expect(highlights).toHaveCount(5)
  await ledgerDot.click({ button: 'right' })
  await action('Show impact').click()
  const tracePanel = page.getByRole('complementary', { name: 'Trace connections' })
  await expect(tracePanel).toContainText('Ledger')
  await expect(tracePanel).toContainText('Payment gateway')
  await page.getByRole('button', { name: 'Close trace' }).click()
  await ledgerDot.click({ button: 'right' })
  await action('Trace path from here').click()
  await page.locator('[data-node="ops-checkout"]').click({ button: 'right' })
  await action('Trace path to here').click()
  await expect(tracePanel).toContainText('Shortest path')
  await expect(tracePanel).toContainText('Checkout API')
  await page.getByRole('button', { name: 'Close trace' }).click()
  await ledgerDot.click({ button: 'right' })
  await action('Show in Explorer').click()
  await expect(page.getByLabel('Knowledge details').getByRole('heading', { name: 'Ledger' })).toBeVisible()
  await page.getByRole('button', { name: 'Close details' }).click()
  await page.getByRole('tab', { name: 'Graph', exact: true }).click()
  await ledgerName.click()
  await assertCause('Ledger')
  await expect(hint).toHaveCount(0)
  await expect(labels).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to ring' }).click()
  await expect(labels).toHaveCount(5)
  await expect(page.locator('path[data-traced]')).toHaveCount(4)
  await expect(page.locator('.kg-incident')).toContainText('Simulated')
  const trigger = page.getByRole('button', { name: 'Incident impact, 2 downstream services' })
  const details = page.getByRole('dialog', { name: 'Incident impact' })
  await expect(details).toBeHidden()
  await trigger.click()
  await expect(details).toContainText('Suspected root cause')
  await expect(details).toContainText('DB instance storage-full')
  await expect(details).toContainText('Affected service')
  await expect(details).toContainText('Potential impact')
  assert.deepEqual(await canvas.boundingBox(), frame)
  if (process.env.CAPTURE) await page.screenshot({ path: join(process.env.CAPTURE, 'incident-impact.png') })
  await expect(page.locator('[data-node="ops-ledger"]')).toHaveAttribute(
    'aria-description',
    'Suspected root cause',
  )
  await expect(page.locator('[data-node="ops-payments"]')).toHaveAttribute(
    'aria-description',
    'Affected service',
  )
  await expect(page.locator('[data-node="ops-checkout"]')).toHaveAttribute(
    'aria-description',
    'Potential impact',
  )
  const ledger = page.locator('[data-node="ops-ledger"]')
  await expect(page.locator('.ds-radial-ambient')).toHaveCount(0)
  const label = details.getByRole('button', { name: /Ledger/ })
  await label.hover()
  await expect(page.locator('[data-preview][data-highlight="ops-ledger"]')).toBeVisible()
  await expect(page.locator('[data-preview][data-highlight="ops-ledger"] path')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(page.locator('[data-preview]')).toHaveCount(0)
  await trigger.press('ArrowDown')
  await expect(label).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(details.getByRole('button', { name: /RDS/ })).toBeFocused()
  await expect(page.locator('[data-preview]')).toBeVisible()
  await page.getByPlaceholder('Search knowledge').click()
  await expect(details).toBeHidden()
  await expect(page.locator('[data-preview]')).toHaveCount(0)
  await trigger.click()
  await details.getByRole('button', { name: /Checkout API/ }).click()
  await expect(details).toBeHidden()
  await expect(page.locator('[data-node="ops-checkout"]')).toHaveAttribute('aria-pressed', 'true')
  const impactModal = page.getByRole('dialog', { name: 'Service impact' })
  const path = impactModal.getByRole('list', { name: 'Dependency path' })
  await expect(impactModal.locator('h2')).toHaveText('Checkout API')
  await expect(impactModal).toContainText('Potential impact')
  await expect(impactModal).toContainText('Payment gateway · High authorization latency')
  await expect(path.locator('li span')).toHaveText([
    'Checkout API',
    'Payment gateway',
    'Ledger',
    'RDS · ledger-primary',
  ])
  await expect(path).toContainText('Depends on · Catalog, Tempo')
  await path.getByRole('button', { name: /Payment gateway/ }).click()
  await expect(impactModal.locator('h2')).toHaveText('Payment gateway')
  await expect(impactModal).toContainText('Reported impact')
  await expect(impactModal).toContainText('VictoriaMetrics')
  await expect(path.locator('li span')).toHaveText(['Payment gateway', 'Ledger', 'RDS · ledger-primary'])
  await path.getByRole('button', { name: /Ledger Suspected root cause/ }).click()
  await assertCause('Ledger')
  await page.getByRole('button', { name: 'Back to ring' }).click()
  const checkout = page.locator('[data-node="ops-checkout"]')
  await checkout.hover()
  await expect(hint).toContainText('Potential impact')
  await expect(hint).toContainText('Payment gateway')
  await expect(hint).not.toContainText('VictoriaLogs')
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  await ledger.hover()
  await expect(hint).toContainText('VictoriaLogs')
  assert.deepEqual(await layout(), original)
  await expect(page.locator('[data-highlight="ops-ledger"]')).toBeVisible()
  await ledger.click()
  await expect(highlights).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to ring' }).click()
  await expect(highlights).toHaveCount(5)
  await page.getByRole('link', { name: 'Clear incident highlight' }).click()
  await expect(highlights).toHaveCount(0)
  await expect(labels).toHaveCount(0)
  assert.deepEqual(await layout(), original)
  // Clearing the incident returns its header space to the graph.
  const expanded = await canvas.boundingBox()
  assert.equal(expanded.width, frame.width)
  assert.equal(expanded.x, frame.x)
  assert.equal(expanded.y + expanded.height, frame.y + frame.height)
  assert.ok(expanded.height > frame.height)
  await page.goBack()
  await expect(highlights).toHaveCount(5)
  assert.deepEqual(await canvas.boundingBox(), frame)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  await expect(page.locator('.ds-radial-ambient')).toHaveCount(4)
  await page.getByRole('link', { name: incident.title }).click()
  await expect(page.getByRole('region', { name: 'Infrastructure investigation' })).toBeVisible()
  // Enter through the extension, preserve the scope, and return to the same filtered topology.
  const site = server.resolvedUrls.local[0] + '?example&role=em#/'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(site + 'infrastructure')
  await page.getByRole('button', { name: 'Filter cluster, All clusters' }).click()
  await page.getByRole('option', { name: 'demo-east / shop-demo' }).click()
  await page.getByRole('link', { name: /Payment authorizations timing out/ }).click()
  await expect(page).toHaveURL(/infrastructure\?view=topology&scope=.*&incident=ops-demo-payment-timeouts/)
  await expect(highlights).toHaveCount(5)
  await expect(page.locator('.kg-incident-context')).toContainText('Suspected root cause · Ledger')
  await expect(page.locator('path[data-traced]')).toHaveCount(4)
  await expect(page.locator('[data-attention]')).toHaveCount(0)
  await expect(ledgerDot).toHaveAttribute('aria-description', 'Suspected root cause')
  await ledgerDot.hover()
  await expect(hint).toContainText('VictoriaLogs')
  await expect(redLinks).toHaveCount(4)
  await checkout.click()
  await expect(impactModal).toContainText('No direct evidence ties Checkout API to this incident')
  await path.getByRole('button', { name: /RDS/ }).click()
  await assertCause('RDS · ledger-primary')
  await page.keyboard.press('Escape')
  await expect(redLinks).toHaveCount(4)
  await ledgerDot.click()
  await assertCause('Ledger')
  await page.keyboard.press('Escape')
  await expect(causeModal).toHaveCount(0)
  await expect(redLinks).toHaveCount(4)
  await page.locator('[data-ring-label]').filter({ hasText: 'ledger-primary' }).click()
  await assertCause('RDS · ledger-primary')
  await page.getByLabel('Search topology').click()
  await expect(causeModal).toHaveCount(0)
  await page.getByRole('link', { name: 'Clear incident highlight' }).click()
  await expect(page.getByRole('button', { name: 'Filter cluster, demo-east / shop-demo' })).toBeVisible()
  await expect(highlights).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Topology' })).toHaveAttribute('aria-selected', 'true')
  await page.locator('[data-node="' + incident.id + '"]').click()
  await expect(highlights).toHaveCount(5)
  await expect(page.locator('dialog[data-size="corner"]')).toHaveCount(0)
  await trigger.click()
  await expect(details).toContainText('Payment gateway')
  await expect(details).toContainText('Checkout API')
  await page.keyboard.press('Escape')
  await page.goto(site + 'incidents')
  await page.locator('.ops-list .ops-row').filter({ hasText: incident.title }).click()
  await expect(highlights).toHaveCount(5)
  await expect(page.getByRole('link', { name: incident.title })).toHaveAttribute(
    'href',
    '#/incidents/' + incident.id,
  )
  await page.goto(site + 'knowledge')
  await page.locator('[data-node="' + incident.id + '"]').click()
  await expect(highlights).toHaveCount(5)
  await expect(page.getByRole('link', { name: 'Clear incident highlight' })).toHaveAttribute(
    'href',
    '#/knowledge',
  )
  // Ambiguous procedures cannot supply an action, even when the evidence is available.
  data.items.push({ ...guide, id: guide.id + '-duplicate' })
  await page.reload()
  await expect(redLinks).toHaveCount(4)
  await page.setViewportSize({ width: 390, height: 844 })
  await checkout.click()
  await expect(path).toBeAttached()
  assert.ok(await impactModal.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await path.getByRole('button', { name: /Payment gateway/ }).click()
  await expect(impactModal).toContainText('Reported impact')
  await page.keyboard.press('Escape')
  await ledgerDot.click()
  await expect(causeModal).toContainText('No single runbook matches')
  await expect(causeModal).not.toContainText('Ask Finance')
  await expect(causeModal).toContainText('DB instance storage-full')
  const mobile = await causeModal.boundingBox()
  assert.ok(mobile.x >= 0 && mobile.x + mobile.width <= 390 && mobile.y + mobile.height <= 844)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
