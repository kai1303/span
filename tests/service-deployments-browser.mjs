import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

const site = 'http://127.0.0.1:5296/'
const api = 'http://127.0.0.1:5188'
const base = api + '/api/v1/workspaces/personal'
await isolatedWorkspace(async (restart) => {
  let version = 0
  async function seed(resource, body) {
    const result = await fetch(base + '/' + resource, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '"' + version + '"' },
      body: JSON.stringify(body),
    })
    assert.equal(result.status, 201, await result.text())
    version++
  }
  await seed('projects', { id: 'launch', title: 'Launch' })
  await seed('services', {
    id: 'api',
    title: 'API',
    projectId: 'launch',
    service: {
      tier: 'Critical',
      teamName: 'Commerce',
      repository: 'https://github.com/acme/backend',
    },
  })
  await seed('services', {
    id: 'web',
    title: 'Website',
    service: { tier: 'Standard', teamName: 'Web', dependencies: ['api'] },
  })
  await seed('tasks', { id: 'trace-task', title: 'Verify release', labels: ['acme/backend#42'] })
  await seed('deployments', {
    id: 'prod',
    title: 'v1',
    deployment: {
      serviceId: 'api',
      environment: 'Production',
      at: Date.now() - 3600000,
      outcome: 'Deployed',
    },
  })
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5296,
      strictPort: true,
      proxy: { '/api': { target: api, changeOrigin: true, headers: { Origin: api } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const tab = (name) => page.getByRole('tab', { name, exact: true }).click()
    const dialog = page.getByRole('dialog')
    await page.goto(site + '#/deployments')
    await click('New deployment')
    await dialog.getByRole('searchbox').fill('Commerce')
    await dialog.getByRole('button', { name: /API/ }).click()
    await expect(dialog).toContainText('Launch')
    await expect(dialog).toContainText('https://github.com/acme/backend')
    await dialog.getByText('API', { exact: true }).click()
    await page.getByText('Website', { exact: true }).filter({ visible: true }).first().click()
    await expect(dialog).toContainText('No project')
    await expect(dialog).not.toContainText('https://github.com/acme/backend')
    await page.goto(site + '#/services/api')
    const versions = page.getByRole('region', { name: 'Current versions' })
    await expect(versions).toContainText('v1')
    await expect(versions.locator('.service-version strong > .ds-two-tone')).toHaveCount(3)
    await click('New deployment to Staging')
    await expect(dialog).toContainText('Staging')
    await expect(dialog).toContainText('Launch')
    await dialog.getByPlaceholder('Deployment title').fill('v2-rc')
    await dialog.getByLabel('Revision').fill('23ea8ba')
    await click('Create deployment')
    await expect(versions).toContainText('v2-rc')
    await expect(versions).toContainText('23ea8ba')
    await restart()
    await page.reload()
    await expect(versions).toContainText('v2-rc')
    const items = (await (await fetch(base)).json()).data.items
    const saved = items.find((i) => i.title === 'v2-rc')
    assert.equal(saved.projectId, 'launch')
    assert.equal(saved.deployment.serviceId, 'api')
    assert.equal(saved.deployment.environment, 'Staging')
    await tab('Deployments')
    await page.locator('.service-section').getByText('All environments').click()
    await page.getByText('Staging', { exact: true }).filter({ visible: true }).first().click()
    await expect(page.locator('.service-section button.ops-row')).toHaveCount(1)
    await expect(page.locator('.service-section button.ops-row > span:first-child svg')).toHaveCount(0)
    await page.locator('.service-section button.ops-row').first().click()
    await expect(page.locator('.release-timeline')).toContainText('Deployed to Staging')
    const timeline = page.getByRole('region', { name: 'Release timeline' })
    await expect(timeline).toContainText('Enable GitHub Flow intelligence')
    let repos = ['acme/other']
    await page.route('**/integrations/github/pull-requests', (route) =>
      route.fulfill({
        json: {
          synced: Math.floor(Date.now() / 1000) - 3600,
          selection: { flow: true, insights: true, repos },
          samples: [
            {
              repo: 'acme/backend',
              flow: [
                {
                  number: 42,
                  title: 'Release API',
                  sha: '23ea8ba'.padEnd(40, '0'),
                  merged: Math.floor(Date.now() / 1000) - 600,
                },
              ],
            },
          ],
        },
      }),
    )
    await page.reload()
    await expect(timeline).toContainText('Select acme/backend')
    await expect(timeline.getByRole('link')).toHaveCount(0)
    repos = ['Acme/Backend']
    await page.reload()
    await expect(timeline).toContainText('Release API')
    await expect(timeline).toContainText('Outdated sample')
    await expect(timeline.getByRole('link', { name: /acme.*#42/ })).toHaveAttribute(
      'href',
      'https://github.com/acme/backend/pull/42',
    )
    await expect(timeline.getByRole('link', { name: /Merge commit/ })).toHaveAttribute(
      'href',
      'https://github.com/acme/backend/commit/' + '23ea8ba'.padEnd(40, '0'),
    )
    await timeline.getByRole('button', { name: 'Verify release' }).click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await click('Go back')
    await expect(page.locator('.service-section button.ops-row')).toHaveCount(1)
    await tab('DORA metrics')
    await expect(page.locator('.service-section')).toContainText('1 deployment in 30 days')
    const release = page.locator('.ops-proof > button').first()
    await expect(release.locator('strong')).toBeVisible()
    await expect(release.locator('svg')).toHaveCount(0)
    await tab('Dependencies')
    await expect(page.locator('.service-section')).toContainText('Website')
    await tab('Overview')
    await page.setViewportSize({ width: 360, height: 800 })
    await expect(versions).toContainText('Development')
    assert.equal(await versions.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    await page.goto(site + '?example#/deployments/ops-release-4')
    const sample = page.getByRole('region', { name: 'Release timeline' })
    await expect(sample).toContainText('Audit event coverage')
    await expect(sample).toContainText('Consumer lag above threshold')
    await expect(sample.locator('li[data-kind="merge"] > .ds-two-tone')).toBeVisible()
    await expect(sample.locator('li[data-kind]:not(:has(> .ds-two-tone))')).toHaveCount(0)
    await expect(sample.getByRole('link')).toHaveCount(0)
    assert.equal(await sample.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    if (process.env.SPAN_QA_DIR) {
      await page.setViewportSize({ width: 1340, height: 910 })
      await page.waitForTimeout(350)
      await page.screenshot({ path: process.env.SPAN_QA_DIR + '/trace.png' })
    }
    assert.deepEqual(errors, [])
    console.log(
      'Service selection, project inheritance, staging save and restart, release trace, history, DORA and mobile passed.',
    )
  } finally {
    await browser.close()
    await server.close()
  }
})
