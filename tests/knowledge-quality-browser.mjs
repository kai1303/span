// Brave uses local fixtures for all workspace requests. Run after npm run build.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { item, proof } from './graph-retrieval-fixture.mjs'

const data = {
  ...exampleData(),
  items: [item('service', 'ledger', 'Ledger'), item('project', 'rollout', 'Checkout rollout')],
}
const conflict = (id, name) =>
  proof(id, 'Platform Team', 'team', 'is part of', name, 'department', {
    approved: false,
    conflict: true,
    title: 'Platform planning',
    definition: { status: 'certified', builtin: 'partOf' },
  })
const claims = [
  proof('proposal', 'Search Team', 'team', 'maintains', 'Indexer', 'component', { approved: false }),
  conflict('first', 'Operations'),
  conflict('second', 'Engineering'),
  proof('a', 'Platform Team', 'team', 'maintains', 'Payment API', 'api'),
  proof('b', 'Platform Team', 'team', 'maintains', 'Payments API', 'api'),
]
const knowledge = {
  claims,
  automatic: true,
  next: null,
  last: null,
  available: [],
  selection: { agent: 'codex', documents: [], sources: [], allDocuments: true },
}
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5295, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 880 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  let version = 1,
    check
  await page.route('**/api/**', (r) => {
    // Graph can warm the local search index before the first tab change.
    if (
      r.request().url().endsWith('/search') &&
      r.request().method() === 'POST' &&
      r.request().postDataJSON().prepare === true
    ) {
      return r.fulfill({ json: { revision: 1 } })
    }
    if (r.request().url().endsWith('/knowledge/runs') && r.request().method() === 'POST') {
      check = r.request().postDataJSON()
      knowledge.gaps = knowledge.gaps.filter((g) => g.kind !== 'dependency')
      version++
      return r.fulfill({ status: 202, json: {} })
    }
    if (r.request().method() !== 'GET') errors.push(r.request().method())
    return r.fulfill({
      json: r.request().url().endsWith('/ai-sync') ? { version, knowledge } : { revision: 1, data },
      headers: { ETag: '"1"' },
    })
  })
  await page.goto('http://127.0.0.1:5295/?role=em#/knowledge')
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const quality = page.getByRole('region', { name: 'Knowledge quality' })
  await tab('Quality').waitFor()
  const views = page.getByRole('tablist', { name: 'Knowledge view' })
  const icons = views.locator('[role="tab"] > .ds-two-tone')
  await expect(icons).toHaveCount(5)
  await expect(tab('Review 3')).toBeVisible()
  for (const width of [320, 390, 580, 944, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(tab('Quality')).toBeVisible()
    assert.equal(await views.locator('.ds-two-tone:visible').count(), 5, 'hidden view icon at ' + width)
    assert.ok(
      await views
        .locator('.ds-segment-label')
        .evaluateAll((labels) => labels.every((el) => el.scrollWidth <= el.clientWidth)),
      'clipped view label at ' + width,
    )
    assert.equal(
      Math.round((await tab('Graph').boundingBox()).y),
      Math.round((await tab('Quality').boundingBox()).y),
      'tabs wrapped at ' + width,
    )
  }
  await tab('Ontology').click()
  await expect(page.locator('.ko .kg-row > .ds-two-tone').first()).toBeVisible()
  await tab('Graph').press('End')
  await expect(tab('Quality')).toBeFocused()
  await expect(tab('Quality')).toHaveAttribute('aria-selected', 'true')
  await expect(quality.locator('article')).toHaveCount(6)
  await expect(quality.locator('article .kg-row > .ds-two-tone')).toHaveCount(6)
  await quality.locator('article').first().getByRole('button', { expanded: false }).click()
  const review = quality.getByRole('button', { name: 'Review link' })
  await expect(review).toHaveCount(2)
  for (const width of [1366, 944, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    if (process.env.CAPTURE)
      await page.screenshot({ path: process.env.CAPTURE + '/quality-' + width + '.png' })
    for (const locator of [quality, page.locator('.kg-tools')]) {
      assert.ok(await locator.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'overflow at ' + width)
    }
  }
  await page.setViewportSize({ width: 944, height: 844 })
  await review.last().click()
  const active = page.locator('.kn-summary[aria-expanded=true]')
  await expect(active).toContainText('Engineering')
  await expect(active).toBeFocused()
  await expect(page.getByRole('button', { name: 'Approve link', exact: true })).toHaveCount(0)
  await tab('Quality').click()
  await quality.getByRole('button', { name: /Filter findings/ }).click()
  await page.getByRole('option', { name: /Duplicates/ }).click()
  await expect(quality.locator('article')).toHaveCount(1)
  await quality.locator('.kg-row').click()
  await quality.locator('.kg-neighbor').filter({ hasText: 'Payments API' }).click()
  await expect(page.locator('.kg-detail-body h2')).toHaveText('Payments API')
  await tab('Quality').click()
  for (const claim of claims) claim.conflict = false
  version++
  await quality.getByRole('button', { name: 'Refresh knowledge' }).click()
  await expect(quality.locator('article')).toHaveCount(5)
  await expect(quality).not.toContainText('Conflicting evidence')
  await page.getByLabel('Search findings').fill('ledger')
  await expect(quality.locator('article')).toHaveCount(1)
  data.items[0].owner = 'owner'
  data.items.push(item('person', 'owner', 'Ari'))
  await page.reload()
  await tab('Quality').click()
  await expect(quality.locator('article')).toHaveCount(4)
  await expect(quality).not.toContainText('Ledger')
  knowledge.selection.waiting = ['slack', 'googlemeet']
  knowledge.next = Math.floor(Date.now() / 1000) + 14400
  knowledge.last = { at: Math.floor(Date.now() / 1000), targeted: 4, added: 1 }
  knowledge.gaps = [
    { kind: 'owner', record: 'rollout' },
    { kind: 'decision', record: 'rollout' },
    { kind: 'dependency', record: 'ledger' },
    { kind: 'corroboration', claim: 'a' },
  ]
  claims.find((c) => c.id === 'a').confidence = {
    score: 55,
    providers: 1,
    support: 35,
    citation: 10,
    recency: 10,
    review: 0,
  }
  await quality.getByRole('button', { name: 'Refresh knowledge' }).click()
  await quality.getByRole('button', { name: /Knowledge gaps · 4/ }).click()
  await expect(quality.locator('.kq-heading > .ds-two-tone')).toBeVisible()
  await expect(quality).toContainText('Waiting for Slack and Google Meet')
  await expect(quality).toContainText('Automatic checks on')
  for (const width of [1366, 944, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(quality.locator('.kq-gap')).toHaveCount(4)
    assert.ok(await quality.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'gap overflow at ' + width)
    if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/gaps-' + width + '.png' })
  }
  await quality.getByText('Check now', { exact: true }).click()
  await expect(quality.locator('.kq-gap')).toHaveCount(3)
  assert.deepEqual(check, { selection: knowledge.selection, schedule: true, automatic: true })
  await quality.getByRole('button', { name: /Single source app/ }).click()
  await expect(page.locator('.kn-summary[aria-expanded=true]')).toContainText('Confidence 55/100')
  assert.deepEqual(errors, [])
  console.log('Brave verified 4 checks, Review focus, Explorer, updates and 4 viewport sizes.')
} finally {
  await browser.close()
  await server.close()
}
