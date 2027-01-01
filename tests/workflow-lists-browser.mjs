import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { resources } from '../src/domains/resources.ts'

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5370 } })
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
const cases = [
  ['risks', 'processor', '.rk-list'],
  ['commitments', 'update', '.dc-list'],
  ['decisions', 'rollout', '.dc-list'],
  ['strategy?tab=objective', 'payments', '.ok-list'],
  ['strategy?tab=initiative', 'reliability', '.st-table'],
  ['home', 'migrate', '.em-pins'],
  ['projects/migrate', 'review', '.ed-links'],
  ['tasks/review', 'brief', '.it-links .cr-list'],
]
try {
  for (const width of [1380, 390]) {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 900 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const data = exampleData('2026-12-26')
    const find = (id) => data.items.find((row) => row.id === id)
    find('migrate').pinned = true
    find('brief').sourceId = 'review'
    let revision = 1
    const writes = []
    let reject = false
    await page.route('**/api/**', (route) => {
      const req = route.request()
      if (req.method() === 'PUT') {
        const row = req.postDataJSON()
        writes.push({ row, path: new URL(req.url()).pathname })
        if (reject) return route.fulfill({ status: 409, json: { title: 'Fixture conflict' } })
        const saved = { ...row, updated: row.updated + 1 }
        data.items = data.items.map((item) => (item.id === row.id ? saved : item))
        return route.fulfill({ json: saved, headers: { ETag: '"' + ++revision + '"' } })
      }
      if (req.method() !== 'GET') return route.abort()
      const json = req.url().endsWith('/workspaces/example') ? { revision, data } : []
      return route.fulfill({ json, headers: { ETag: '"' + revision + '"' } })
    })
    for (const [path, id, selector] of cases) {
      const url = server.resolvedUrls.local[0] + '?example&role=em#/' + path
      await page.goto(url)
      const item = find(id)
      const list = page.locator(selector).filter({ hasText: item.title }).first()
      const trigger = list.getByRole('button', { name: 'Status for ' + item.title + ',' })
      const option = (name) => page.getByRole('option', { name, exact: true })
      console.log(width, path)
      await expect(trigger).toBeVisible()
      await expect(trigger).toHaveAccessibleName(/, In Progress$/)
      await expect(list.locator('button button')).toHaveCount(0)
      const row = trigger.locator('..')
      await expect.poll(() => row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      await trigger.scrollIntoViewIfNeeded()
      await expect(trigger).toBeInViewport({ ratio: 1 })
      if (process.env.CAPTURE) {
        const box = await list.boundingBox()
        const top = Math.max(0, box.y)
        await page.screenshot({
          path: process.env.CAPTURE + '/workflow-' + id + '-' + width + '.png',
          clip: { x: box.x, y: top, width: box.width, height: Math.min(box.y + box.height - top, 245) },
        })
      }
      const before = writes.length
      await trigger.click()
      await expect(option('In Progress')).toHaveAttribute('aria-selected', 'true')
      await page.keyboard.press('Escape')
      await expect(trigger).toBeFocused()
      expect(writes.length).toBe(before)
      if (id === 'payments') {
        reject = true
        await trigger.click()
        await option('Planned').click()
        await expect(page.locator('.st-board [role=alert]')).toHaveText('Fixture conflict')
        await expect(trigger).toHaveAccessibleName(/, In Progress$/)
        reject = false
      }
      const count = writes.length
      await trigger.press('Enter')
      await option('Planned').click()
      await expect(trigger).toHaveAccessibleName(/, Planned$/)
      expect(writes.length).toBe(count + 1)
      expect(writes.at(-1)).toEqual({
        row: { ...item, status: 'Planned' },
        path: '/api/v1/workspaces/example/' + resources[item.kind] + '/' + id,
      })
      await expect(page).toHaveURL(url)
      await expect(page.locator('[data-previewed]')).toHaveCount(0)
      await page.reload()
      await expect(trigger).toHaveAccessibleName(/, Planned$/)
      if (id === 'update') {
        await page.getByRole('tab', { name: 'Board', exact: true }).click()
        const board = page.locator('.dc-board')
        const cardStatus = board.getByRole('button', { name: 'Status for ' + item.title + ',' })
        await cardStatus.click()
        await option('In Progress').click()
        await expect(cardStatus).toHaveAccessibleName(/, In Progress$/)
        await expect(cardStatus.locator('..')).toHaveAttribute('draggable', 'true')
        await page.getByRole('tab', { name: 'Calendar', exact: true }).click()
        await expect(page.locator('.cm-calendar .row-status').first()).toBeVisible()
      }
      if (item.kind === 'issue' || item.kind === 'project') {
        const priority = list.getByRole('button', { name: 'Priority for ' + item.title + ',' })
        const saved = find(id)
        const next = saved.priority === 'High' ? 'Low' : 'High'
        await priority.click()
        await option(next).click()
        await expect(priority).toHaveAccessibleName('Priority for ' + item.title + ', ' + next)
        expect(writes.at(-1).row).toEqual({ ...saved, priority: next })
        await expect(page).toHaveURL(url)
      }
      if (id === 'rollout') {
        await trigger.click()
        await option('Completed').click()
        const outcome = page.getByRole('dialog', { name: 'Record outcome' })
        await expect(outcome).toBeVisible()
        expect(writes.length).toBe(count + 1)
        await outcome.getByRole('textbox').fill('Proceed after testing')
        await outcome.getByRole('button', { name: 'Record outcome' }).click()
        await expect(outcome).toHaveCount(0)
        expect(writes.at(-1).row).toMatchObject({
          status: 'Completed',
          rationale: 'Proceed after testing',
          body: item.body,
        })
      }
      if (id === 'processor' || id === 'reliability') {
        const row = list.locator('[data-record-row="' + id + '"]')
        await row.locator('[data-row-title]').click()
        await expect(row).toHaveAttribute('data-previewed', 'true')
        await page.keyboard.press('Escape')
        await expect(row).not.toHaveAttribute('data-previewed', 'true')
      }
      expect(errors).toEqual([])
    }
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
