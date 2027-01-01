// Direct task runs have a Factory transcript before a chat archive exists.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'

const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 5374, strictPort: false },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  for (const role of ['ic', 'em']) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 860 },
      reducedMotion: role === 'ic' ? 'no-preference' : 'reduce',
    })
    const board = sampleFactory(Date.now())
    const data = contributorExample()
    const [first, second] = board.runs
    const saved = { id: crypto.randomUUID(), title: 'Meeting notes' }
    const writes = []
    const errors = []
    for (const run of board.runs) {
      run.id = crypto.randomUUID()
      run.turns = ['coding', 'testing', 'review'].map((worker, index) => ({
        role: worker,
        attempt: 0,
        threadId: crypto.randomUUID(),
        started: run.created + 1000 * index,
        input: 'Private worker instruction',
        output: worker + ' for ' + run.title,
        elapsedMs: 500,
        activity: [],
      }))
    }
    // Reopen a long conversation while the full-page panel is still expanding.
    first.turns[0].output += '\n\n' + '- Checked the **search** boundary and error handling.\n'.repeat(32)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (route.request().method() !== 'GET') {
        writes.push(path)
        return route.fulfill({ status: 405 })
      }
      if (path.endsWith('/agents')) return route.fulfill({ json: [] })
      if (path.endsWith('/agent-chats')) return route.fulfill({ json: [saved] })
      if (path.endsWith('/agent-chats/' + saved.id)) return route.fulfill({
        json: [{ text: saved.title, reply: 'Friday recap', tools: false, spanMcp: false, pending: false }],
      })
      if (path.includes('/agent-chats/')) {
        errors.push('Unexpected read of an unsaved chat')
        return route.fulfill({ status: 404 })
      }
      if (path.includes('/integrations/')) return route.fulfill({ status: 503, json: {} })
      return route.fulfill({
        json: path.endsWith('/factory') ? board : { revision: 1, data },
        headers: { ETag: '"1"' },
      })
    })
    const start = server.resolvedUrls.local[0] + 'index.html?role=' + role + '#/factory'
    const panel = page.locator('.cp-window')
    const message = panel.getByRole('textbox', { name: 'Message', exact: true })
    const action = (name) => panel.getByRole('button', { name, exact: true })
    const history = page.getByRole('button', { name: 'Chat history', exact: true })
    const open = async (run) => {
      await history.click()
      await page
        .getByRole('region', { name: 'Agent conversations' })
        .getByRole('button', { name: new RegExp(run.title) })
        .click()
      await expect(history).toHaveAttribute('aria-expanded', 'false')
    }
    const list = page.getByRole('region', { name: 'Agent conversations' })
    const commitments = start.replace('#/factory', '#/commitments')
    await page.goto(commitments)
    await expect(history.locator('.sf-history-count')).toHaveText('1')
    await history.click()
    await expect(list.locator('[data-conversation]')).toHaveCount(2)
    await expect(list.getByRole('button', { name: 'Needs you', exact: true })).toBeVisible()
    await list.getByRole('button', { name: saved.title }).click()
    await expect(page).toHaveURL(commitments)
    await expect(panel).toContainText('Friday recap')
    await message.fill('Draft for the meeting')
    await open(first)
    await expect(page).toHaveURL(start)
    await expect(panel).toContainText('review for ' + first.title)
    await expect(message).toHaveText('')
    await expect(page.locator('.sf-actions')).not.toContainText('Needs you')
    await action('Close chat').click()
    await expect(page.locator('.sf-flow .sf-sessions')).toHaveCount(0)
    const search = page.getByRole('searchbox', { name: 'Search sessions' })
    await search.fill('No such task')
    await expect(page.getByText('No matching sessions')).toBeVisible()
    await history.click()
    await expect(list.locator('[data-conversation]')).toHaveCount(2)
    await expect(list).not.toContainText('All runs')
    await expect(list.locator('.sf-list-foot')).toHaveCount(0)
    const find = list.getByRole('searchbox')
    await expect(find).toBeFocused()
    if (process.env.SPAN_QA_DIR) await page.screenshot({ path: process.env.SPAN_QA_DIR + '/history-' + role + '.png' })
    await find.fill('meeting')
    await expect(list.locator('[data-conversation]')).toHaveCount(0)
    await expect(list.getByText(saved.title)).toBeVisible()
    await find.press('Enter')
    await expect(panel).toContainText('Friday recap')
    await expect(message).toHaveText('Draft for the meeting')
    await history.click()
    await expect(list.getByRole('button', { name: 'Remove current chat' })).toBeVisible()
    await expect(list).not.toContainText('All runs')
    await page.keyboard.press('Escape')
    await action('Close chat').click()
    await search.fill('')
    await open(first)
    await expect(panel).toContainText('review for ' + first.title)
    await action('Open full page').click()
    await message.fill('Keep this with the first task')
    await page.reload()
    await expect(panel).toHaveAttribute('aria-label', first.title)
    await expect(action('Restore panel')).toBeVisible()
    await expect(message).toHaveText('Keep this with the first task')
    await expect(panel.getByRole('log')).toHaveCount(1)
    await expect(panel.getByText('review for ' + first.title, { exact: true })).toBeInViewport()
    await expect
      .poll(() =>
        panel.locator('.cp-thread').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight),
      )
      .toBeLessThanOrEqual(2)
    await expect(panel).not.toContainText('Private worker instruction')
    // A reader who scrolled up must keep their place when the panel resizes.
    const transcript = panel.locator('.cp-thread')
    await transcript.hover()
    await page.mouse.wheel(0, -3000)
    await expect.poll(() => transcript.evaluate((el) => el.scrollTop)).toBe(0)
    await page.setViewportSize({ width: 1280, height: 710 })
    await expect(transcript).toBeVisible()
    await expect(panel.getByText('review for ' + first.title, { exact: true })).not.toBeInViewport()
    await page.setViewportSize({ width: 1280, height: 860 })

    await action('Minimize chat').click()
    await page.reload()
    await expect(history).toBeVisible()
    await expect(panel).toHaveCount(0)
    await page.locator('.cp-dock button[aria-haspopup="dialog"]').first().click()
    await expect(panel).toHaveAttribute('aria-label', first.title)
    await expect(message).toHaveText('Keep this with the first task')
    await action('Minimize chat').click()
    await open(second)
    await expect(message).toHaveText('')
    await expect(panel).not.toContainText(first.title)
    await message.fill('Second task draft')
    await page.reload()
    await expect(panel).toHaveAttribute('aria-label', second.title)
    await expect(message).toHaveText('Second task draft')
    await action('Close chat').click()
    await page.reload()
    await expect(history).toBeVisible()
    await expect(panel).toHaveCount(0)
    await open(first)
    await expect(message).toHaveText('Keep this with the first task')
    await action('Request changes in Coding').click()
    await expect(action('Use in Coding')).toBeVisible()
    await expect(action('Send message')).toBeDisabled()
    await action('Return to Review').click()
    await expect(action('Use in Coding')).toHaveCount(0)
    await expect(message).toHaveText('Keep this with the first task')
    await action('Request changes in Coding').click()
    await action('Use in Coding').click()
    await page.reload()
    await expect(panel.locator('.sf-review')).toBeVisible()
    await expect(action('Use in Review')).toBeVisible()
    await expect(message).toHaveText('Keep this with the first task')
    await page.goto('about:blank')
    await page.goto(start + '?run=' + second.id)
    await expect(panel).toHaveAttribute('aria-label', second.title)
    await expect(message).toHaveText('Second task draft')
    await page.goto('about:blank')
    await page.goto(start)
    await expect(history).toBeVisible()
    await expect(panel).toHaveCount(0)
    await open(second)
    await expect(message).toHaveText('Second task draft')
    second.stage = 'discarded'
    await page.reload()
    await expect(history).toBeVisible()
    await expect(panel).toHaveCount(0)
    // Archived chats remain usable even when the task service is unavailable.
    await page.route('**/factory', route => route.fulfill({status: 503, json: { title: 'Unavailable' }}))
    await page.goto(commitments)
    await page.reload()
    await history.click()
    await expect(list).toContainText('Factory tasks are unavailable')
    await list.getByRole('button', { name: saved.title }).click()
    await expect(panel).toContainText('Friday recap')
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('Factory task resume OK')
} finally {
  await browser.close()
  await server.close()
}
