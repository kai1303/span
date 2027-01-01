// Run after npm run build. The API, tokens and provider results are entirely synthetic.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { mockChat } from './agent-browser-fixture.mjs'

const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5388, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  for (const role of ['em', 'ic']) {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const root = '/api/v1/workspaces/' + (role === 'em' ? 'personal' : 'ic')
    const apps = root + '/integrations/apps'
    const names = ['Asana', 'ClickUp', 'Todoist']
    const status = {}
    const feed = {}
    const saves = []
    for (const name of names) {
      status[name.toLowerCase()] = {
        connected: false,
        configured: true,
        version: 0,
        options: null,
        count: 0,
        synced: 0,
        error: null,
        paused: false,
        busy: false,
      }
    }
    await page.route('**/api/**', (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      const respond = (json) => route.fulfill({ json, headers: { ETag: '"1"' } })
      if (path === root) return respond({ revision: 1, data: { items: [], descriptions: {} } })
      if (path === apps) return respond(status)
      if (path === apps + '/feeds/tasks') return respond(feed)
      if (path.startsWith(apps + '/') && req.method() === 'PUT') {
        const id = path.split('/').at(-1)
        const { options, token } = req.postDataJSON()
        saves.push({ id, options, token })
        Object.assign(status[id], { connected: true, options, version: 1, count: 1, synced: 1900000000 })
        feed[id] = {
          paused: false,
          error: null,
          synced: 1900000000,
          followUp: false,
          rows: [{ title: 'Review ' + id, detail: 'Due 2030-01-01', body: '', url: '' }],
        }
        return respond({})
      }
      return route.fulfill({ status: 404, json: { title: 'Unavailable in this fixture' } })
    })
    await mockChat(page)
    const url = 'http://127.0.0.1:5388/?role=' + role
    await page.goto(url + '#/integrations')
    for (const name of names) {
      const id = name.toLowerCase()
      await page.locator('.ic-app').filter({ hasText: name }).first().click()
      const dialog = page.getByRole('dialog')
      const submit = dialog.getByRole('button', { name: 'Connect ' + name })
      await expect(submit).toBeDisabled()
      await dialog.locator('input[type=password]').fill('fixture')
      const scope = dialog.getByRole('textbox').first()
      await scope.fill('../42')
      await expect(submit).toBeDisabled()
      const project = id === 'todoist' ? '' : '42'
      await scope.fill(project)
      await dialog.getByText('Task links', { exact: true }).click()
      await submit.click()
      await expect(dialog.getByRole('button', { name: 'Sync now' })).toBeVisible()
      const saved = saves.at(-1)
      assert.equal(saved.id, id)
      assert.equal(saved.token, 'fixture')
      assert.deepEqual(saved.options.fields, [true, true, false])
      assert.equal(saved.options.project, project)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
    await page.goto(url + '#/tasks')
    for (const name of names) {
      await page.locator('.ia-toggle').filter({ hasText: name }).click()
      await expect(page.locator('.ia-name').filter({ hasText: 'Review ' + name.toLowerCase() })).toBeVisible()
    }
    await page
      .locator('.ia-result')
      .filter({ hasText: 'Review todoist' })
      .getByRole('button', { name: 'Task' })
      .click()
    const draft = page.getByRole('dialog', { name: 'New task' })
    await expect(draft.getByLabel('Task title')).toHaveValue('Review todoist')
    await expect(draft).toContainText('Due 2030-01-01')
    assert.deepEqual(errors, [])
    console.log(role, 'verified setup, scope validation, field selection, task feeds and draft creation')
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
