import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5369 } })
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const data = exampleData('2026-12-26')
  const priorities = ['Urgent', 'High', 'Medium', 'Low', undefined]
  const cases = [
    ['tasks', 'issue', '.cr-list'],
    ['projects', 'project', '.pr-list'],
  ]
  for (const [, kind] of cases) {
    const rows = data.items.filter((r) => r.kind === kind)
    rows.forEach((r, i) => {
      r.priority = priorities[i % priorities.length]
    })
    if (kind === 'issue') rows[4].status = 'Canceled'
  }
  for (const [theme, width] of [
    ['dark', 1380],
    ['light', 390],
  ]) {
    const page = await browser.newPage({
      reducedMotion: width < 500 ? 'reduce' : 'no-preference',
      viewport: { width, height: 900 },
    })
    const workspace = structuredClone(data)
    let revision = 1
    const writes = []
    let rejectNext = false
    await page.addInitScript((value) => localStorage.setItem('span.theme.v1', value), theme)
    await page.route('**/api/**', (route) => {
      const request = route.request()
      if (request.method() === 'PUT') {
        const row = request.postDataJSON()
        writes.push({ url: request.url(), row, version: request.headers()['if-match'] })
        if (rejectNext) {
          rejectNext = false
          return route.fulfill({ status: 409, json: { title: 'Fixture save failed' } })
        }
        const saved = { ...row, updated: row.updated + 1 }
        workspace.items = workspace.items.map((item) => (item.id === row.id ? saved : item))
        return route.fulfill({ json: saved, headers: { ETag: '"' + ++revision + '"' } })
      }
      if (request.method() !== 'GET') return route.abort()
      const json = request.url().endsWith('/workspaces/example') ? { revision, data: workspace } : []
      return route.fulfill({ json, headers: { ETag: '"' + revision + '"' } })
    })
    for (const [route, kind, selector] of cases) {
      await page.goto(server.resolvedUrls.local[0] + '?example&role=em#/' + route)
      const list = page.locator(selector).first()
      const rows = data.items.filter((r) => r.kind === kind)
      await expect(list.locator('.row-priority')).toHaveCount(rows.length)
      const positions = await list
        .locator('.row-priority')
        .evaluateAll((icons) => icons.map((icon) => icon.getBoundingClientRect().left))
      expect(new Set(positions).size).toBe(1)
      const picker = (row) => list.getByRole('button', { name: 'Priority for ' + row.title + ',' })
      for (const record of rows.slice(0, priorities.length)) {
        const { id, priority } = record
        const row = list.locator('[data-record-row="' + id + '"]')
        const trigger = kind === 'issue' ? row.locator('[data-row-title]') : row
        const icon = picker(record)
        const label = (priority || 'No') + ' priority'
        await expect(trigger).toHaveAccessibleDescription(label)
        await expect(icon).toHaveAccessibleName(
          'Priority for ' + record.title + ', ' + (priority || 'No priority'),
        )
        await expect(icon.locator('svg')).toBeVisible()
        if (!priority) await expect(icon.locator('rect')).toHaveCount(3)
        else {
          const token = priority === 'Urgent' ? '--negative' : '--priority-' + priority.toLowerCase()
          await expect(icon.locator('svg')).toHaveAttribute('stroke', 'var(' + token + ')')
        }
      }
      await expect.poll(() => list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      if (process.env.CAPTURE) {
        await page.evaluate(() => document.fonts.ready)
        const box = await list.boundingBox()
        await page.screenshot({
          clip: { ...box, height: Math.min(box.height, 368) },
          path: process.env.CAPTURE + '/' + route + '-' + theme + '.png',
        })
      }
      const item = rows[0]
      const icon = picker(item)
      const option = (name) => page.getByRole('option', { name, exact: true })
      const before = writes.length
      const originalURL = page.url()
      const initialVersion = revision
      await icon.click()
      await expect(option('Urgent')).toHaveAttribute('aria-selected', 'true')
      if (process.env.CAPTURE) {
        const box = await icon.boundingBox()
        await page.screenshot({
          clip: { x: box.x - 8, y: box.y - 8, width: 310, height: 275 },
          path: process.env.CAPTURE + '/' + route + '-priority-menu-' + theme + '.png',
          animations: 'disabled',
        })
      }
      await page.keyboard.press('Escape')
      await expect(icon).toBeFocused()
      expect(writes).toHaveLength(before)
      await icon.click()
      await option('Low').click()
      await expect(icon).toHaveAccessibleName(/, Low$/)
      expect(writes).toHaveLength(before + 1)
      expect(writes[before].url).toMatch(new RegExp('/' + route + '/' + item.id + '$'))
      expect(writes[before].row).toEqual({ ...item, priority: 'Low' })
      expect(writes[before].version).toBe('"' + initialVersion + '"')
      await expect(page).toHaveURL(originalURL)
      await expect(page.locator('[data-previewed]')).toHaveCount(0)
      await page.reload()
      await expect(icon).toHaveAccessibleName(/, Low$/)
      rejectNext = true
      await icon.click()
      await option('High').click()
      await expect(page.locator('.cr-collection [role=alert]')).toContainText('Fixture save failed')
      await expect(icon).toHaveAccessibleName(/, Low$/)
      await icon.press('Enter')
      await expect(option('Low')).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('0')
      await expect(icon).toHaveAccessibleName(/, No priority$/)
      expect(writes).toHaveLength(before + 3)
      expect(writes.at(-1).row).not.toHaveProperty('priority')
      await expect(page.locator('.cr-collection [role=alert]')).toHaveCount(0)
      await expect(page).toHaveURL(originalURL)
      await icon.click()
      await option('Medium').click()
      await expect(icon).toHaveAccessibleName(/, Medium$/)
      await expect(page).toHaveURL(originalURL)
      const status = list.getByRole('button', { name: 'Status for ' + item.title + ',' })
      const previous = workspace.items.find((r) => r.id === item.id)
      const count = writes.length
      await expect(list.locator('.row-status')).toHaveCount(rows.length)
      await status.click()
      await expect(option('In Progress')).toHaveAttribute('aria-selected', 'true')
      if (process.env.CAPTURE) {
        const box = await status.boundingBox()
        await page.screenshot({
          clip: { x: Math.min(box.x - 8, width - 320), y: box.y - 8, width: 320, height: 275 },
          path: process.env.CAPTURE + '/' + route + '-status-menu-' + theme + '.png',
          animations: 'disabled',
        })
      }
      await page.keyboard.press('Escape')
      await expect(status).toBeFocused()
      expect(writes).toHaveLength(count)
      await status.click()
      await option('Completed').click()
      await expect(status).toHaveAccessibleName(/, Completed$/)
      expect(writes).toHaveLength(count + 1)
      expect(writes.at(-1).row).toEqual({ ...previous, status: 'Completed' })
      if (kind === 'issue')
        await expect(list.getByRole('checkbox', { name: 'Reopen ' + item.title })).toBeChecked()
      await expect(page).toHaveURL(originalURL)
      await expect(page.locator('[data-previewed]')).toHaveCount(0)
      await page.reload()
      await expect(status).toHaveAccessibleName(/, Completed$/)
      rejectNext = true
      await status.click()
      await option('Planned').click()
      await expect(page.locator('.cr-collection [role=alert]')).toContainText('Fixture save failed')
      await expect(status).toHaveAccessibleName(/, Completed$/)
      await status.press('Enter')
      await expect(option('Completed')).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('5')
      await expect(status).toHaveAccessibleName(/, Canceled$/)
      await expect(page.locator('.cr-collection [role=alert]')).toHaveCount(0)
      await status.click()
      await option('In Progress').click()
      await expect(status).toHaveAccessibleName(/, In Progress$/)
      await expect(icon).toHaveAccessibleName(/, Medium$/)
      await expect(page).toHaveURL(originalURL)
      if (kind === 'issue')
        await expect(list.getByRole('checkbox', { name: 'Complete ' + item.title })).not.toBeChecked()
      const tab = (name) => page.getByRole('tab', { name, exact: true }).click()
      await tab('Board')
      await expect(page.locator('.board .card')).toHaveCount(rows.length)
      await tab('Timeline')
      await expect(page.locator('.timeline .record')).toHaveCount(rows.length)
      await tab('List')
      await expect(list.locator('.row-priority')).toHaveCount(rows.length)
      console.log(route, theme, width, 'passed')
    }
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
