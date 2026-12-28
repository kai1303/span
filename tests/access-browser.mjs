import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { initialPlan } from '../src/domains/people/onboarding/model.ts'

await isolatedWorkspace(async () => {
  const host = 'http://127.0.0.1:5188'
  const api = host + '/api/v1/workspaces/personal'
  const manager = { ...draftItem('person'), title: 'Maya Lee' }
  const person = { ...draftItem('person'), title: 'Sample Engineer', onboarding: initialPlan() }
  const path = '/integrations/access/' + person.id
  const timings = { GET: [], POST: [] }
  async function request(method = 'GET', data, expected = 200, etag = '"1"', endpoint = api + path) {
    const start = performance.now()
    const response = await fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json', 'If-Match': etag },
      body: JSON.stringify(data),
    })
    const body = await response.json()
    const elapsed = performance.now() - start
    assert.equal(response.status, expected, JSON.stringify(body).slice(0, 220))
    if (response.ok && endpoint === api + path) timings[method].push(elapsed)
    return body
  }
  const github = person.onboarding.lists[1][2]
  github.owner = manager.id
  github.access.level = 'Member'
  github.access.binding = { provider: 'GitHub', target: 'sample/platform', account: 'test-account' }
  await request('POST', { items: [manager, person], descriptions: {} }, 200, '"0"', api + '/imports')
  for (const workspace of ['ic', 'example', 'ic-example'])
    await request('GET', undefined, 404, '', 'http://127.0.0.1:5188/api/v1/workspaces/' + workspace + path)
  const grant = { system: 'GitHub', owner: manager.id, level: 'Member', binding: github.access.binding }
  const body = { grant, person: person.title, version: 0, action: 'Check' }
  await request('POST', body, 412, '"0"')
  await request(
    'POST',
    { ...body, grant: { ...grant, binding: { ...grant.binding, account: 'someone-else' } } },
    422,
  )
  await request('POST', { ...body, action: 'Grant' }, 409)
  for (let i = 0; i < 12; i++) {
    await request('POST', { ...body, version: i * 2 }, 202)
    let history = await request()
    for (let n = 0; n < 100 && history.jobs[0]?.result === 'Running'; n++) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      history = await request()
    }
    assert.equal(history.jobs[0]?.result, 'Review')
    assert.match(history.jobs[0]?.message, /disabled in isolated/)
  }
  await request('POST', body, 409)
  for (const [method, values] of Object.entries(timings)) {
    values.sort((a, b) => a - b)
    console.log(
      method,
      values.length,
      'p50/p95/max ms',
      ...[0.5, 0.95, 1].map((q) => values[Math.ceil(q * values.length) - 1].toFixed(2)),
      'misses',
      values.filter((ms) => ms >= 200).length,
    )
  }
  const server = await preview({
    build: { outDir: process.env.OB_DIST ?? 'dist' },
    preview: {
      host: '127.0.0.1',
      port: 5309,
      strictPort: true,
      proxy: { '/api': { target: host, changeOrigin: true, headers: { Origin: host } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).click()
    const option = (name) => page.getByRole('option', { name, exact: true }).click()
    const dialog = page.getByRole('dialog').first()
    const url = 'http://127.0.0.1:5309/?role=em#/team/' + person.id + '?tab=access'
    await page.goto(url)
    await click('Edit access for GitHub')
    await expect(dialog).toContainText('disabled in isolated')
    await click('Cancel')
    // The only positive grant is an intercepted browser fixture. The isolated server cannot call providers.
    let version = 0
    const jobs = []
    await page.route('**' + path, async (route) => {
      const req = route.request()
      const headers = { etag: '"1"' }
      if (req.method() === 'GET') return route.fulfill({ headers, json: { jobs, version } })
      const command = req.postDataJSON()
      assert.deepEqual(command.grant, grant)
      assert.equal(command.version, version)
      assert.equal(command.action, version ? 'Grant' : 'Check')
      jobs.unshift({
        grant,
        action: command.action,
        at: Date.now(),
        result: version ? 'Granted' : 'Absent',
        message: '',
      })
      version += 2
      await route.fulfill({ status: 202, headers, json: { version: version - 1 } })
    })
    await click('Edit access for GitHub')
    await click('Check membership')
    await expect(dialog).toContainText('No membership found')
    if (process.env.CAPTURE)
      await page.screenshot({ path: process.env.CAPTURE + '/onboarding-grant.png', animations: 'disabled' })
    await click('Approve and grant')
    await expect(dialog).toContainText('Membership confirmed')
    await expect(page.getByRole('button', { name: /^Access status/ })).toContainText('Granted')
    await click('Cancel')
    await page.reload()
    await expect(page.getByRole('button', { name: 'Edit access for GitHub' })).toContainText('Granted')
    for (const [provider, title, targetField, target, accountField, account] of [
      ['Slack', 'Slack', 'Channel ID', 'C12345678', 'Slack member ID', 'U12345678'],
      ['GitLab', 'Issue tracker', 'GitLab.com project ID', '142', 'GitLab.com user ID', '717'],
    ]) {
      await click('Edit access for ' + title)
      await click(/^Access owner/)
      await option(manager.title)
      await click(/^Access integration/)
      await option(provider)
      await page.getByLabel(targetField).fill(target)
      await page.getByLabel(accountField).fill(account)
      await click('Save access')
      await expect(dialog).toHaveCount(0)
      await page.reload()
      await expect(page.getByRole('button', { name: 'Edit access for ' + title })).toContainText(target)
    }
    assert.equal(version, 4)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.httpServer.close()
  }
})
