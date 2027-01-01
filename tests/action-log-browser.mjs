import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { item } from './graph-retrieval-fixture.mjs'
import { mockChat } from './agent-browser-fixture.mjs'

const data = {
  items: [
    item('project', 'p', 'Checkout'),
    item('issue', 'a', 'Fix navigation', { projectId: 'p' }),
    item('issue', 'b', 'Add support links'),
  ],
  descriptions: {},
  readAt: 0,
}
const changes = Array.from({ length: 102 }, (_, i) => ({
  at: new Date(2026, 11, 30, 10, -i).getTime(),
  revision: 102 - i,
  record: i === 0 ? null : i === 101 ? 'b' : i === 100 ? 'p' : 'a',
  kind: i === 100 ? 'project' : 'issue',
  operation: i === 0 ? 'deleted' : i < 100 ? 'updated' : 'created',
  fields: i < 100 ? ['status'] : [],
}))
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 15399, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 844 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const errors = []
  const offsets = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => localStorage.setItem('workspace.default-agent.v1', 'codex'))
  await page.route('**/api/**', (r) => {
    const url = new URL(r.request().url())
    const headers = { ETag: '"102"' }
    if (url.pathname.endsWith('/activity') && url.searchParams.has('offset')) {
      const start = Number(url.searchParams.get('offset'))
      offsets.push(start)
      const entries = changes.slice(start, start + 100)
      return r.fulfill({ json: { entries, more: start + entries.length < changes.length }, headers })
    }
    if (url.pathname.endsWith('/ai-sync'))
      return r.fulfill({ json: { version: 1, knowledge: { claims: [], actions: [] } } })
    if (url.pathname.endsWith('/tech-blogs'))
      return r.fulfill({ json: { version: 1, syncing: false, posts: {}, sources: [] } })
    if (/\/(timeline|activity|events|ownership-changes)$/.test(url.pathname)) return r.fulfill({ json: [] })
    return r.fulfill({ json: { revision: 102, data }, headers })
  })
  await mockChat(page)
  await page.goto('http://127.0.0.1:15399/?role=em#/action-history')
  const history = page.getByRole('region', { name: 'Action history' })
  const rows = history.locator('article')
  const search = history.getByLabel('Search this list')
  const button = (name) => page.getByRole('button', { name })
  const option = (name) => page.getByRole('option', { name })
  await expect(rows).toHaveCount(100)
  await expect(history.getByText('Open record')).toHaveCount(0)
  await expect(rows.filter({ hasText: 'Deleted task' }).getByRole('button')).toHaveCount(0)
  await expect(history.getByRole('button', { name: 'Load older actions' })).toBeVisible()
  assert.deepEqual(offsets, [0])
  await page.keyboard.press('Control+f')
  await expect(search).toBeFocused()
  await search.fill('TASK-B')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Add support links')
  assert.deepEqual(offsets, [0, 100])
  await search.press('Escape')
  await expect(rows).toHaveCount(100)
  await button('Show more actions').click()
  await expect(rows).toHaveCount(102)
  const created = rows.getByRole('img', { name: 'Created' })
  const updated = rows.getByRole('img', { name: 'Updated' })
  await expect(created).toHaveCount(2)
  await expect(updated).toHaveCount(99)
  const iconColor = (icon) => icon.first().evaluate((el) => getComputedStyle(el).color)
  const green = await iconColor(created)
  const blue = await iconColor(updated)
  assert.notEqual(green, blue)
  await button(/Filter action/).click()
  await expect(option('Created').locator('svg.lucide-circle-plus')).toHaveCSS('color', green)
  await expect(option('Updated').locator('svg.lucide-pencil')).toHaveCSS('color', blue)
  await option('Created').click()
  await expect(button(/Filter action/).locator('svg.lucide-circle-plus')).toHaveCSS('color', green)
  await expect(rows).toHaveCount(2)
  await button('Add filter').click()
  await option('Record type').click()
  await option(/task/i).click()
  await button('Apply').click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Add support links')
  for (const width of [1280, 858, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const chip = history.locator('.vx-edit .clip')
    expect(await chip.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    expect(await history.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }
  await search.fill('missing text')
  await expect(history).toContainText('No matching actions')
  await button('Clear filters').click()
  await expect(search).toHaveValue('')
  await expect(rows).toHaveCount(102)
  await page.setViewportSize({ width: 1280, height: 844 })
  await button('Display options').click()
  await button(/Ordering/).click()
  await option('Title').click()
  await expect(rows.first()).toContainText('Add support links')
  await button(/Grouping/).click()
  await option('Action').click()
  await page.keyboard.press('Escape')
  await expect(history.locator('.vx-group')).toHaveCount(3)
  await button('Toggle breakdown').click()
  await history
    .getByRole('complementary', { name: 'Breakdown' })
    .getByRole('button', { name: /Created/ })
    .click()
  await expect(rows).toHaveCount(2)
  await expect(history.getByRole('button', { name: 'Refresh' })).toHaveCount(0)
  const task = rows.filter({ hasText: 'Add support links' })
  const preview = page.getByRole('dialog', { name: 'TASK-B' })
  await task.locator('time').click()
  await expect(preview).toBeVisible()
  await preview.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(preview).toBeHidden()
  await expect(rows).toHaveCount(2)
  await task.getByRole('button', { name: /Add support links/ }).press('Enter')
  await expect(preview).toBeVisible()
  // A linked approval has two independent targets, the record and its undo control.
  data.actions = [
    {
      id: 101,
      at: changes[1].at,
      key: 'Status/task',
      field: 'status',
      record: 'a',
      updated: data.items[1].updated,
      before: 'Planned',
      after: 'Backlog',
      undone: null,
    },
  ]
  await page.reload()
  const approval = rows.filter({ hasText: 'Planned → Backlog' })
  await approval.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Undo action' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'TASK-A' })).toHaveCount(0)
  await button('Cancel').click()
  await approval.getByText('Fix navigation').click()
  await expect(page.getByRole('dialog', { name: 'TASK-A' })).toBeVisible()
  assert.deepEqual(errors, [])
  console.log(
    'Action history search across pages, filters, reset, sort, grouping, breakdown and narrow layouts passed.',
  )
} finally {
  await browser.close()
  await server.close()
}
