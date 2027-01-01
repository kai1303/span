import { mockChat } from './agent-browser-fixture.mjs'
// After npm run build. Use LIVE_CODEX=1 to run the optional synthetic Codex check.
// All workspace data and all knowledge GETs are isolated browser fixtures.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { claims, source } from './graph-retrieval-fixture.mjs'

const live = process.env.LIVE_CODEX === '1'
async function check() {
  const server = await preview({
    configFile: false,
    preview: {
      host: '127.0.0.1',
      port: 5297,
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
    const data = { ...exampleData(), items: source.items }
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
    const errors = [],
      requests = []
    let reads = 0
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(7500)
    await page.addInitScript(() => localStorage.setItem('workspace.default-agent.v1', 'codex'))
    await page.route('**/api/**', (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (path.endsWith('/answers')) {
        const input = req.postDataJSON()
        requests.push(input)
        // Only send the isolated question and synthetic snapshot to live Codex.
        if (live && requests.length === 1 && input.agent === 'codex' && !input.toolFiles)
          return route.continue()
        return route.fulfill({
          contentType: 'application/x-ndjson',
          body: '{"text":"Retrieval checked."}\n{"done":true}\n',
        })
      }
      if (req.method() !== 'GET') return route.abort()
      let json = { revision: 1, data }
      if (path.endsWith('/ai-sync'))
        json = { version: 1, knowledge: { claims, available: [], selection: null, next: null, last: null } }
      if (path.endsWith('/ai-sync/knowledge'))
        json = ++reads === 1 ? claims : claims.filter((c) => c.id !== 'second')
      return route.fulfill({ json, headers: { ETag: '"1"' } })
    })
    await mockChat(page)
    await page.goto('http://127.0.0.1:5297/?role=em#/knowledge')
    await expect(page.getByRole('tab', { name: 'Graph', exact: true })).toBeVisible()
    await page.keyboard.press('Control+j')
    const send = async (text) => {
      await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text)
      await page.getByRole('button', { name: 'Send message', exact: true }).click()
    }
    const q =
      'Which teams depend on Billing API? Explain the chain and cite each of the three sources using their exact links.'
    await send(q)
    await expect.poll(() => requests.length).toBe(1)
    const input = requests[0]
    assert.deepEqual(
      input.context.graphTrace.path.map((s) => s.relation),
      ['calls', 'calls', 'maintains'],
    )
    assert.deepEqual(
      input.context.knowledge.map((c) => c.steps),
      [[1], [2], [3]],
    )
    assert.doesNotMatch(JSON.stringify(input), /Archive Team|DO NOT SEND/)
    const log = page.getByRole('log')
    if (live) {
      await expect(log).toContainText('Commerce Team', { timeout: 95000 })
      for (const word of ['Storefront', 'Checkout API']) await expect(log).toContainText(word)
      for (const c of input.context.knowledge)
        await expect(log.locator('a[href="' + c.url + '"]').first()).toBeAttached({ timeout: 12000 })
      console.log('Verified a live answer with three cited links.')
    } else await expect(log).toContainText('Retrieval checked.')
    await send('Which teams depend on Billing API?')
    await expect.poll(() => requests.length).toBe(2)
    assert.equal(reads, 2)
    assert.doesNotMatch(JSON.stringify(requests[1].context), /Commerce Team|retry storm/)
    assert.deepEqual(errors, [])
    console.log('Brave verified fresh multi-hop retrieval and withdrawal.')
  } finally {
    await browser.close()
    await server.close()
  }
}
if (live) await isolatedWorkspace(check)
else await check()
