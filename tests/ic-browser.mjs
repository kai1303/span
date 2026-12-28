import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { query } from '../server/clickhouse.ts'
import { draftItem } from '../src/workspace.ts'
import { isolatedWorkspace } from './rest-fixture.mjs'

const root = 'http://127.0.0.1:5188/api/v1/workspaces/'
const site = 'http://127.0.0.1:5291/'
async function get(path) {
  const response = await fetch(root + path)
  assert.equal(response.status, 200, path)
  return response.json()
}

async function saveTask(role) {
  const response = await fetch(root + role + '/tasks', {
    method: 'POST',
    headers: { 'If-Match': '"0"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...draftItem('issue'), id: 'same', title: role + ' task' }),
  })
  assert.equal(response.status, 201)
}
async function saveConnection(database, role) {
  const connection = {
    viewer: { id: role, login: role },
    selection: {
      repos: [role + '/repo'],
      requests: true,
      firstReview: false,
      mergeTime: false,
      delivery: true,
      insights: false,
    },
    paused: role === 'personal',
    synced: 1,
    next: 1,
    samples: [{ repo: role + '/repo', open: 0, merged: 0, waiting: [], firstReview: [], mergeTime: [] }],
    error: null,
  }
  await query(
    'INSERT INTO ' + database + '.sync_log FORMAT JSONEachRow',
    JSON.stringify({
      stream: 'github/pull-requests',
      key: '',
      version: 1,
      payload: JSON.stringify([1, connection]),
    }),
  )
}

await isolatedWorkspace(async (restart, database) => {
  assert.equal((await get('ic')).revision, 0)
  assert.equal((await get('ic/integrations/github')).connected, false)
  for (const name of ['example', 'ic-example', 'ic-other']) {
    assert.equal((await fetch(root + name + '/integrations/github')).status, 404)
  }
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5291,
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
  })
  page.on('request', (r) => {
    const space = new URL(r.url()).pathname.match(/^\/api\/v1\/workspaces\/([^/]+)/)?.[1]
    if (!space) return
    const role = new URL(r.frame().url()).searchParams.get('role')
    const allowed = role === 'ic' ? ['ic', 'ic-example'] : ['personal', 'example']
    if (!allowed.includes(space)) errors.push(role + ' accessed ' + r.url())
  })
  const shot = async (name) => {
    if (process.env.SPAN_QA_DIR)
      await page.screenshot({
        path: process.env.SPAN_QA_DIR + '/' + name + '.png',
        animations: 'disabled',
        fullPage: true,
      })
  }
  try {
    const setup = page.getByRole('heading', { name: 'Connect your apps' })
    const appButton = (name) => page.getByRole('button', { name: name + ', Connect', exact: true })
    const team = page.locator('.navlink[href="#/team"]')
    await page.goto(site)
    await page.locator('[data-role=em]').click()
    await expect(setup).toBeVisible()
    await expect(page.getByText(/into your EM workspace/)).toBeVisible()
    await expect(appButton('GitHub')).toBeVisible()
    await shot('setup-em')
    await appButton('GitHub').click()
    await expect(page.getByRole('button', { name: 'Verify GitHub account' })).toBeVisible()
    await expect(page.getByText(/GH_CONFIG_DIR/)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Skip for now' }).click()
    await expect(team).toBeVisible()
    await page.reload()
    await expect(team).toBeVisible()
    await expect(setup).toHaveCount(0)
    await page.evaluate(() => localStorage.removeItem('span.em.integration-guide.v1'))
    await page.reload()
    await appButton('GitHub').click()
    await saveConnection(database, 'personal')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('personal/repo', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('1 connected')).toBeVisible()
    await page.getByRole('button', { name: 'Continue to Home' }).click()
    await expect(team).toBeVisible()
    await page.evaluate(() => localStorage.removeItem('span.em.integration-guide.v1'))
    await page.reload()
    await expect(team).toBeVisible()
    await expect(setup).toHaveCount(0)
    await saveTask('personal')
    await page.getByLabel('Switch role, currently EM').click()
    await page.locator('[data-role=ic]').click()
    await expect(setup).toBeVisible()
    await expect(page.getByText(/into your IC workspace/)).toBeVisible()
    await expect(appButton('GitHub')).toBeVisible()
    await shot('setup')
    await appButton('Google Calendar').click()
    await expect(page.getByRole('heading', { name: 'Calendar sync' })).toBeVisible()
    await page.keyboard.press('Escape')
    await appButton('Linear').click()
    await expect(page.getByText('Personal API key', { exact: true })).toBeVisible()
    await shot('setup-linear')
    await page.keyboard.press('Escape')
    await expect(appButton('Linear')).toBeFocused()
    await page.setViewportSize({ width: 390, height: 835 })
    await shot('setup-mobile')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.getByRole('button', { name: /Show all .* apps/ }).click()
    await expect(appButton('GitLab')).toBeFocused()
    await appButton('PagerDuty').click()
    await expect(page.getByText('REST API key', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Skip for now' }).click()
    await expect(page.getByText('No open tasks.')).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 920 })
    await page.reload()
    await expect(setup).toHaveCount(0)
    await expect(page.getByText('No open tasks.')).toBeVisible()
    await expect(page.locator('a[href="#/team"]')).toHaveCount(0)
    await shot('empty')
    await page.getByText('Connect apps').click()
    const github = page.locator('.ic-app').filter({ hasText: 'GitHub' })
    await expect(github).toContainText('Not connected')
    await github.click()
    await expect(page.getByText(/GH_CONFIG_DIR/)).toBeVisible()
    await shot('github')
    await page.keyboard.press('Escape')
    await page.locator('.ic-app').filter({ hasText: 'Linear' }).click()
    await expect(page.getByText('Personal API key', { exact: true })).toBeVisible()
    await page.goto(site + '?example&role=ic#/home')
    const task = page.getByText('Trace slow searches', { exact: true }).first()
    await expect(task).toBeVisible()
    await shot('home')
    await task.click()
    await expect(page.getByLabel('Open full page')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByText('Draft standup').click()
    await expect(page.getByText('Completed since yesterday', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 835 })
    await page.reload()
    await expect(task).toBeVisible()
    await shot('mobile')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.locator('.navlink[href="#/integrations"]').click()
    await github.click()
    await page.getByText('Open personal workspace').click()
    await expect(page).toHaveURL(site + '?role=ic#/integrations')
    await expect(github).toContainText('Not connected')
    // A fresh browser preference and an initially empty IC workspace.
    const forgetSkip = () => page.evaluate(() => localStorage.removeItem('span.ic.integration-guide.v1'))
    await forgetSkip()
    await page.goto(site + '?role=ic')
    await appButton('GitHub').click()
    await expect(page.getByText(/GH_CONFIG_DIR/)).toBeVisible()
    // Simulate the background worker finishing without contacting GitHub.
    await saveConnection(database + '_ic', 'ic')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('ic/repo', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('1 connected')).toBeVisible()
    await shot('setup-connected')
    await page.getByRole('button', { name: 'Continue to Home' }).click()
    await expect(page.getByText('No open tasks.')).toBeVisible()
    await forgetSkip()
    await page.reload()
    await expect(page.getByText('No open tasks.')).toBeVisible()
    await expect(setup).toHaveCount(0)
    await page.goto('about:blank')
    await saveTask('ic')
    await restart()
    for (const role of ['ic', 'personal']) {
      assert.equal((await get(role + '/tasks/same')).title, role + ' task')
      assert.equal((await get(role + '/integrations/github')).account, role)
      assert.deepEqual((await get(role + '/integrations/github/pull-requests')).selection.repos, [
        role + '/repo',
      ])
    }
    assert.equal((await get('example')).revision, 0)
    assert.equal((await get('ic-example')).revision, 1)
    await page.goto(site + '?role=ic#/home')
    await expect(page.getByText('ic task', { exact: true })).toBeVisible()
    await expect(page.getByText('personal task', { exact: true })).toHaveCount(0)
    await page.getByLabel('Switch role, currently IC').click()
    await page.locator('[data-role=em]').click()
    await expect(page.locator('.navlink[href="#/team"]')).toBeVisible()
    await page.locator('.navlink[href="#/integrations"]').click()
    await expect(github).toContainText('Paused')
    await github.click()
    await expect(page.getByText('personal/repo', { exact: true })).toBeVisible()
    await expect(page.getByText('ic/repo', { exact: true })).toHaveCount(0)
    assert.deepEqual(errors, [])
    console.log('EM and IC onboarding and workspace isolation passed')
  } catch (e) {
    console.log(errors, (await page.locator('body').innerText()).slice(-600))
    await shot('failure')
    throw e
  } finally {
    await browser.close()
    await server.close()
  }
})
