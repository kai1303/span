import { mockAgent } from './agent-browser-fixture.mjs'
// Run via the ignored Rust knowledge_browser test. The fixture supplies an isolated API.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { join } from 'node:path'

const host = process.argv[2]
assert.match(host, /^127\.0\.0\.1:\d+$/)
const server = await preview({
  preview: {
    host: '127.0.0.1',
    port: 5296,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://' + host,
        changeOrigin: false,
        headers: { host: '127.0.0.1:5188', origin: 'http://127.0.0.1:5188' },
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
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: 'AI sync' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const capture = async (name) => {
    for (const width of [390, 1366]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      const panel = dialog.getByRole('tabpanel')
      await expect(panel).toBeVisible()
      const box = await dialog.boundingBox()
      assert.ok(box.x >= -1 && box.x + box.width <= width + 1, JSON.stringify(box))
      assert.ok(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), name + ' overflows ' + width)
      if (process.env.CAPTURE)
        await dialog.screenshot({
          path: join(process.env.CAPTURE, name + (width === 390 ? '-mobile' : '') + '.png'),
          animations: 'disabled',
        })
    }
  }
  const root = 'http://127.0.0.1:5296/?role=em#/'
  let answer
  await mockAgent(page)
  await page.route('**/answers', (route) => {
    answer = route.request().postDataJSON()
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: '{"text":"Evidence received."}\n{"done":true}\n',
    })
  })
  await page.goto(root + 'integrations')
  await button('AI sync').click()
  await page.getByRole('dialog', { name: 'AI sync' }).getByRole('tab', { name: 'Knowledge' }).click()
  await expect(button('Extract and schedule')).toBeDisabled()
  const notion = page.getByRole('checkbox', { name: 'Notion pages' })
  const confluence = page.getByRole('checkbox', { name: 'Confluence Cloud pages' })
  for (const provider of [notion, confluence]) {
    await expect(provider).toBeEnabled()
    await expect(provider).not.toBeChecked()
  }
  await capture('span-knowledge-empty')
  const allDocuments = page.getByRole('switch', { name: 'All eligible documents, including future ones' })
  await allDocuments.click()
  await expect(notion).not.toBeChecked()
  await expect(confluence).not.toBeChecked()
  await expect(button('Choose documents')).toBeDisabled()
  await expect(button('Extract and schedule')).toBeEnabled()
  await allDocuments.click()
  await button('Choose documents').click()
  await page.getByRole('option', { name: /Migration checklist/ }).click()
  await page.keyboard.press('Escape')
  await capture('span-knowledge-long')
  await dialog.getByRole('button', { name: /Migration checklist/ }).click()
  await page.getByRole('option', { name: /Migration checklist/ }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('checkbox', { name: 'Slack mentions' }).click()
  await page.getByRole('checkbox', { name: 'Google Meet transcripts' }).click()
  await button('Choose documents').click()
  await page.getByRole('option', { name: 'Delivery plan' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('switch', { name: 'Repeat every 4 hours' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Automatically accept corroborated links' })).toBeChecked()
  await capture('span-knowledge-sources')
  await button('Extract and schedule').click()
  const rows = dialog.locator('article')
  await expect(rows).toHaveCount(3)
  await expect(button('Approve link')).toHaveCount(1)
  await expect(rows.first().locator('blockquote')).toBeVisible()
  await expect(dialog).toContainText('Confidence')
  await expect(dialog).toContainText('Observation recency')
  await capture('span-knowledge-review')
  await button('Pause schedule').click()
  await expect(button('Pause schedule')).toHaveCount(0)
  await rows
    .filter({ hasText: 'Slack mentions' })
    .getByRole('button', { name: /Slack mentions/ })
    .click()
  await expect(dialog.locator('blockquote')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(dialog.locator('blockquote')).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(dialog.locator('blockquote')).toHaveCount(1)
  await expect(dialog.locator('blockquote')).toContainText('security sign-off')
  await button('Dismiss').click()
  await expect(rows).toHaveCount(2)
  await expect(dialog.getByRole('button', { expanded: true })).toBeFocused()
  const plan = rows.filter({ hasText: 'Delivery plan' })
  await plan.getByRole('button', { name: /Delivery plan/ }).click()
  await expect(plan.locator('blockquote')).toContainText('Payment migration depends on Ledger.')
  await plan.getByRole('button', { name: 'Approve link' }).click()
  await expect(rows).toHaveCount(1)
  await expect(dialog.locator('blockquote')).toContainText('rollback steps')
  await button('View approved').click()
  await expect(button('Remove link')).toBeVisible()
  await button('Choose sources').click()
  await expect(page.getByRole('switch', { name: 'Repeat every 4 hours' })).not.toBeChecked()
  await button('Back to links').click()
  await expect(button('Remove link')).toBeVisible()
  await capture('span-knowledge-approved')
  await page.keyboard.press('Escape')
  await page.goto(root + 'knowledge')
  await page.getByRole('tab', { name: 'Quality', exact: true }).click()
  const quality = page.getByRole('region', { name: 'Knowledge quality' })
  await quality.getByRole('button', { name: /Knowledge gaps/ }).click()
  await expect(quality).toContainText('Automatic checks off')
  await expect(quality).toContainText('No decision linked')
  await expect(quality).toContainText('Single source app')
  await expect(
    quality
      .locator('.kq-gap')
      .filter({ hasText: 'No dependency linked' })
      .filter({ hasText: 'Payment migration' }),
  ).toHaveCount(0)
  await quality.getByRole('button', { name: /Filter knowledge gaps/ }).click()
  await page.getByRole('option', { name: /Single source app/ }).click()
  await quality.locator('.kq-gap').filter({ hasText: 'Payment migration' }).click()
  await expect(page.locator('.kn-summary[aria-expanded=true]')).toContainText('Confidence 60/100')
  await page.getByRole('tab', { name: 'Quality', exact: true }).click()
  await page.getByRole('tab', { name: 'Review 1' }).click()
  await expect(button('Approve link')).toBeVisible()
  await page.getByRole('button', { name: 'Choose sources', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Slack mentions' })).toBeChecked()
  await button('Back to links').click()
  await expect(button('Approve link')).toBeVisible()
  if (process.env.CAPTURE)
    await page.screenshot({ path: join(process.env.CAPTURE, 'span-knowledge-page.png') })
  await page.goto(root + 'projects/migration')
  await page.keyboard.press('Control+j')
  await button('Trace links').click()
  await button('Send message').click()
  await expect(page.getByRole('log')).toContainText('Depends on · Ledger')
  assert.equal(answer, undefined)
  await page.getByRole('textbox', { name: 'Message' }).fill('What dependencies does this project have?')
  await button('Send message').click()
  await expect(page.getByRole('log')).toContainText('Evidence received.')
  assert.equal(answer.context.knowledge.length, 1)
  assert.deepEqual(answer.context.knowledge[0].confidence, { score: 60, providers: 1 })
  assert.equal(answer.context.knowledge[0].quote, 'Payment migration depends on Ledger.')
  assert.ok(answer.context.relationships.some((r) => r.relation === 'dependsOn'))
  await page.keyboard.press('Control+j')
  await page.goto(root + 'integrations')
  await page.getByRole('button', { name: /^AI sync/ }).click()
  await dialog.getByRole('tab', { name: 'Knowledge' }).click()
  await button('View approved').click()
  await button('Remove link').click()
  await expect(dialog).toContainText('No approved links yet.')
  await button('View proposed').click()
  await button('Dismiss').click()
  await expect(dialog).toContainText('No links awaiting review.')
  await capture('span-knowledge-complete')
  await page.keyboard.press('Escape')
  await page.goto(root + 'knowledge')
  const tab = (name) => page.getByRole('tab', { name })
  await tab(/^Ontology/).click()
  await tab(/^Discovery/).click()
  const definition = page.getByRole('button', { name: /Team stewards Service/ })
  await definition.click()
  await expect(page.locator('.ko .kg-evidence')).toContainText('Platform Team stewards Ledger.')
  await expect(button('Certify')).toBeDisabled()
  await page.getByLabel('Meaning', { exact: true }).fill('Provides ongoing maintenance')
  await page.getByLabel('Aliases', { exact: true }).fill('looks after')
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 870 })
    for (const selector of ['.kg-tools', '.ko']) {
      assert.ok(
        await page.locator(selector).evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        selector + ' overflow at ' + width,
      )
    }
    if (process.env.CAPTURE)
      await page.screenshot({ path: join(process.env.CAPTURE, 'span-definition-' + width + '.png') })
  }
  await button('Certify').click()
  await button('Review links').click()
  await expect(page.locator('.kn-evidence')).toContainText('Provides ongoing maintenance')
  await button('Approve link').click()
  await expect(page.locator('.kn-review')).toContainText('Link approved.')
  await tab(/^Explorer/).click()
  // Explorer lists entities. The approved predicate appears in the team's connections.
  const team = page.locator('.kg-row').filter({ hasText: 'Platform Team' })
  const ledger = page.locator('.kg-row').filter({ hasText: 'Ledger' })
  await team.click()
  const details = page.getByLabel('Knowledge details')
  await expect(details.locator('.kg-neighbor')).toContainText('stewards')
  await expect(details.locator('.kg-neighbor')).toContainText('Ledger')
  await button('Close details').click()
  await tab(/^Ontology/).click()
  await tab(/^Discovery/).click()
  await definition.click()
  await button('Revoke').click()
  await expect(button('Reopen')).toBeVisible()
  await tab(/^Explorer/).click()
  await expect(ledger).toContainText('0 links')
  await expect(team).toHaveCount(0)
  await tab(/^Review/).click()
  await button('Choose sources').click()
  await expect(notion).not.toBeChecked()
  await expect(confluence).not.toBeChecked()
  await notion.check()
  await confluence.check()
  const automatic = page.getByRole('switch', { name: 'Automatically accept corroborated links' })
  await expect(automatic).toBeChecked()
  await automatic.click()
  await button('Extract now').click()
  const proposals = page.locator('.kn-review article')
  await expect(proposals).toHaveCount(2)
  const spec = proposals.filter({ hasText: 'Notion · Delivery spec' })
  const summary = spec.locator('.kn-summary')
  if ((await summary.getAttribute('aria-expanded')) !== 'true') await summary.click()
  await expect(spec.locator('blockquote')).toContainText('Payment migration depends on Ledger.')
  await expect(spec.getByRole('link', { name: 'Open source' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.notion\.so\//,
  )
  await spec.getByRole('button', { name: 'Approve link' }).click()
  await expect(proposals).toHaveCount(1)
  await expect(proposals).toContainText('Confluence Cloud · Delivery spec')
  await button('Dismiss').click()
  await expect(proposals).toHaveCount(0)
  await tab(/^Explorer/).click()
  await page.locator('.kg-row[data-record-row=migration]').click()
  await expect(details.locator('.kg-neighbor').filter({ hasText: 'Ledger' })).toContainText('Depends on')
  await button('Close details').click()
  await page.goto(root + 'integrations')
  await page.locator('.ic-app').filter({ hasText: 'Slack messages' }).click()
  await button('Edit sync').click()
  await page.getByLabel('Sync channels and threads for Knowledge').check()
  await page.getByLabel('Also import mentions to My tasks').uncheck()
  await page.getByLabel('Channel IDs').fill('D123')
  await expect(button('Save and sync')).toBeDisabled()
  await page.getByLabel('Channel IDs').fill('C123')
  await page
    .getByLabel('Thread links', { exact: true })
    .fill('https://example.slack.com/archives/C123/p1700000001000001?thread_ts=1700000000.000001&cid=C123')
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 854 })
    const setup = page.getByRole('dialog')
    assert.ok(await setup.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
    if (process.env.CAPTURE)
      await page
        .getByRole('dialog')
        .screenshot({ path: join(process.env.CAPTURE, 'slack-' + width + '.png') })
  }
  await button('Save and sync').click()
  await expect(page.getByText('Knowledge history', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('button', { name: /^AI sync/ }).click()
  await dialog.getByRole('tab', { name: 'Knowledge' }).click()
  await button('Choose sources').click()
  const history = page.getByRole('checkbox', { name: 'Slack channels and threads' })
  await expect(history).not.toBeChecked()
  await history.check()
  await expect(history).toBeChecked()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
