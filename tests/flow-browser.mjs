import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async (restart) => {
  const root = 'http://127.0.0.1:5188/api/v1/workspaces/personal'
  const write = async (method, path, revision, body) => {
    const response = await fetch(root + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"' },
      body: JSON.stringify(body),
    })
    assert.ok(response.ok, method + ' ' + path + ' ' + response.status)
  }
  await write('POST', '/tasks', 0, { id: 'active', title: 'Durable task', status: 'Planned' })
  await write('PATCH', '/tasks/active', 1, { status: 'In Progress' })
  await write('PATCH', '/tasks/active', 2, { title: 'Edited task' })
  await write('PATCH', '/tasks/active', 3, { status: 'Completed' })
  await write('PATCH', '/tasks/active', 4, { status: 'In Progress' })
  await restart()
  const transitions = await fetch(root + '/task-transitions')
  assert.equal(transitions.headers.get('etag'), '"5"')
  assert.deepEqual(
    (await transitions.json()).active.map((e) => e[1]),
    ['Planned', 'In Progress', 'Completed', 'In Progress'],
  )
  assert.deepEqual(await (await fetch(root.replace('personal', 'example') + '/task-transitions')).json(), {})
  await write('DELETE', '/tasks/active', 5)
  await write('POST', '/tasks', 6, { id: 'active', title: 'New lifetime', status: 'Backlog' })
  assert.deepEqual(
    (await (await fetch(root + '/task-transitions')).json()).active.map((e) => e[1]),
    ['Backlog'],
  )
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5298,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5188',
          changeOrigin: true,
          headers: { Origin: 'http://127.0.0.1:5188' },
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
    page.on('pageerror', (err) => errors.push(String(err)))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
    })
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const flow = page.getByRole('region', { name: 'Flow intelligence' })
    const tab = (name) => flow.getByRole('tab', { name, exact: true }).click()
    const btn = (name) => flow.getByRole('button', { name })
    const shot = async (name) => {
      await flow.scrollIntoViewIfNeeded()
      if (process.env.CAPTURE)
        await flow.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
      expect(await flow.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy()
    }
    await page.goto('http://127.0.0.1:5298/?example&role=em#/insights')
    await expect(flow).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await flow.scrollIntoViewIfNeeded()
    await expect(btn(/Investigate with AI/)).toBeEnabled()
    await flow.locator('.recharts-bar-rectangle path:visible').first().click({ trial: true })
    await page.mouse.move(0, 0)
    await shot('cycle')
    await btn(/Merge to production/).click()
    await btn(/payments#101/).click()
    await expect(flow).toContainText('Add payment capture logs')
    await expect(flow).toContainText('Verify capture logs')
    await shot('trace')
    await btn(/Cycle ends at/).click()
    await page.getByRole('option', { name: 'Through production' }).click()
    await expect(flow).toContainText('2 complete timelines')
    await flow.locator('.recharts-bar-rectangle path:visible').first().click()
    await expect(flow.locator('.fi-list .fi-row').first()).toBeVisible()
    await tab('Reviews')
    await shot('reviews')
    await btn(/Review breakdown/).click()
    await page.getByRole('option', { name: 'Team', exact: true }).click()
    await expect(flow).toContainText('Commerce')
    await btn(/awaiting review/).click()
    await expect(flow).toContainText('Handle gateway retries')
    await flow.locator('.fi-grid button:enabled').first().click()
    await expect(flow.locator('.fi-list .fi-row').first()).toBeVisible()
    await tab('Work')
    await flow.locator('.hm-chart-marker').first().press('Enter')
    await expect(flow).toContainText('Task history')
    await shot('work')
    await tab('Paths')
    await shot('paths')
    await flow
      .getByRole('button', { name: /Changes requested,/ })
      .first()
      .click()
    await expect(flow.locator('.fi-list .fi-row').first()).toBeVisible()
    const moves = page.getByRole('region', { name: 'Next Moves' })
    await moves.getByRole('button', { name: /Show all/ }).click()
    await moves.getByRole('button', { name: /Clear the review queue/ }).click()
    await expect(moves).toContainText('Handle gateway retries')
    await page.route('**/example/answers', async (route) => {
      const { context, question } = route.request().postDataJSON()
      assert.match(question, /Investigate delivery flow/)
      assert.ok(context.current.merged > 0)
      assert.doesNotMatch(JSON.stringify(context), /span-example|gateway|Verify capture/)
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: '{"text":"Rotate review duty for one week."}\n{"done":true}\n',
      })
    })
    await btn('Investigate with AI').click()
    await click('Run investigation')
    await expect(page.getByRole('dialog')).toContainText('Rotate review duty')
    await click('Draft follow-up')
    await expect(page.getByRole('dialog', { name: 'Create issue' })).toContainText('Rotate review duty')
    await page.keyboard.press('Escape')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    for (const name of ['Cycle time', 'Reviews', 'Work', 'Paths']) {
      await tab(name)
      await shot('mobile-' + name)
    }
    await page.goto('http://127.0.0.1:5298/?example&role=ic#/insights')
    await expect(flow).toBeVisible()
    await tab('Work')
    await shot('contributor')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})
