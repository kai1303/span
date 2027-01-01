import { mockAgent } from './agent-browser-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'

await isolatedWorkspace(async () => {
  const target = 'http://127.0.0.1:5188'
  const api = target + '/api/v1/workspaces/example'
  const task = {
    ...draftItem('issue'),
    title: 'Review the rollback plan',
    status: 'In Progress',
    priority: 'High',
  }
  const other = { ...draftItem('person'), title: 'Outside this turn' }
  const seed = await fetch(api + '/imports', {
    method: 'POST',
    headers: { 'If-Match': '"0"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [task, other], descriptions: {} }),
  })
  assert.equal(seed.status, 200, await seed.text())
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
    const page = await browser.newPage({ viewport: { width: 1150, height: 840 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const base = 'http://127.0.0.1:5309/?example&role=em#/'
    const href = '#/tasks/' + task.id
    const fence = (data) => '\n\n```agent-component\n' + JSON.stringify(data) + '\n```'
    const events = (list) => list.map((e) => JSON.stringify(e) + '\n').join('')
    let calls = 0
    await page.route('**/answers', async (route) => {
      const { context } = route.request().postDataJSON()
      calls++
      if (calls === 1) assert.ok(context.records.some((record) => record.href === href))
      else assert.equal(context, undefined)
      const reply =
        'See [the task](' +
        href +
        ').' +
        fence({ type: 'entity', href }) +
        fence({ type: 'entity', href: '#/team/' + other.id })
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: events([{ text: reply.slice(0, 55) }, { text: reply.slice(55) }, { done: true }]),
      })
    })
    await mockAgent(page)
    await page.goto(base + 'tasks')
    await button('Agent').click()
    const field = page.getByRole('textbox', { name: 'Message', exact: true })
    const log = page.getByRole('log')
    await field.fill('Show my current task')
    await button('Send message').click()
    const card = log.locator('.ar-entity-row a').first()
    await expect(card).toContainText(task.title)
    await expect(log.locator('.ar-entity-row')).toContainText('In Progress')
    await expect(card).toHaveAttribute('href', href)
    const link = log.getByRole('link', { name: 'the task', exact: true }).first()
    await expect(link).toHaveAttribute('href', href)
    await link.hover()
    const preview = log.getByRole('tooltip')
    await expect(preview).toContainText(task.title)
    await expect(preview).toContainText('High')
    await expect(preview).toContainText('In Progress')
    await page.keyboard.press('Escape')
    await expect(preview).toHaveCount(0)
    await expect(log.locator('.ar-entity-missing')).toHaveCount(1)
    await expect(log).not.toContainText(other.title)
    await button('Remove context').click()
    await field.fill('Check again')
    await button('Send message').click()
    await expect(log.locator('.ar-entity-missing')).toHaveCount(3)
    await expect(log.locator('.ar-entity-row')).toHaveCount(1)
    await expect(log.locator('.ar-entity-inline')).toHaveCount(2)
    await link.press('Enter')
    await expect(page).toHaveURL(base + 'tasks/' + task.id)
    await page.goto(base + 'tasks')
    await page.reload()
    // The prior chat is restored with context detached. Suggestions belong to a new chat.
    await button('Chat history').click()
    await page.getByRole('dialog', { name: 'Chat history' }).getByRole('button', { name: 'New chat', exact: true }).click()
    await button('Recent items').click()
    await button('Send message').click()
    await expect(card).toContainText(task.title)
    assert.equal(calls, 2)
    assert.deepEqual(errors, [])
    assert.equal((await fetch(api)).headers.get('etag'), seed.headers.get('etag'))
  } finally {
    await browser.close()
    await server.close()
  }
})
