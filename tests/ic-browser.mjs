import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { samplePulls, contributorFlow, sampleEngineering } from '../src/domains/workspace/samplePulls.ts'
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
  const now = Date.now()
  const personal = role === 'ic'
  const connection = {
    viewer: { id: role, login: role },
    selection: {
      repos: [role + '/repo'],
      requests: true,
      firstReview: false,
      mergeTime: false,
      delivery: true,
      insights: personal,
      personal,
      flow: personal,
      engineering: personal,
    },
    paused: role === 'personal',
    synced: Math.floor(now / 1000),
    next: 1,
    samples: personal
      ? [
          {
            ...samplePulls(now)[0],
            repo: 'ic/repo',
            flow: contributorFlow(now),
            engineering: sampleEngineering(now),
          },
        ]
      : [{ repo: role + '/repo', open: 0, merged: 0, waiting: [], firstReview: [], mergeTime: [] }],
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
  for (const fields of [
    { standupThrough: Date.now() },
    { checkpoint: { at: 0, note: 'Invalid time' } },
    { checkpoint: { at: Date.now(), note: 'x'.repeat(1001) } },
  ]) {
    const invalid = await fetch(root + 'ic/tasks', {
      method: 'POST',
      headers: { 'If-Match': '"0"', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...draftItem('issue'), title: 'Invalid checkpoint', ...fields }),
    })
    assert.equal(invalid.status, 422)
  }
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
    // Home previews the shared reader. Keep every other IC resource and all writes role-scoped.
    if (role === 'em' && r.method() === 'GET' && r.url() === site + 'api/v1/workspaces/ic/tech-blogs') return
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
    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    const group = (name) => nav.getByRole('button', { name, exact: true })
    const myTasks = nav.getByRole('link', { name: 'My tasks', exact: true })
    const taskTabs = page.getByRole('tablist', { name: 'My tasks' })
    const taskTab = (name) => taskTabs.getByRole('tab', { name, exact: true })
    const pullTabs = page.getByRole('tablist', { name: 'Pull request views' })
    const checkTaskView = async (name) => {
      await expect(page.locator('main > header')).toHaveCount(1)
      await expect(page.locator('main > header').getByRole('link', { name: 'My tasks' })).toBeVisible()
      await expect(page.locator('main > header').getByRole('tablist')).toHaveCount(0)
      await expect(page.locator('.em-content').getByRole('tablist', { name: 'My tasks' })).toBeVisible()
      await expect(taskTabs.getByRole('tab', { selected: true })).toHaveAttribute(
        'aria-controls',
        'ic-task-view',
      )
      await expect(taskTabs.getByRole('tab')).toHaveText(['Tasks', 'Waiting on', 'Pull requests'])
      await expect(taskTabs.getByRole('tab', { selected: true })).toHaveText(name)
      await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible()
      if (page.viewportSize().width > 840) {
        await expect(nav.locator('[aria-current]')).toHaveCount(1)
        await expect(myTasks).toHaveAttribute('aria-current', 'page')
      }
    }
    const reviews = nav.getByRole('link', { name: '2 pending reviews' })
    const waitingCount = myTasks.locator('.ic-waiting-count')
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
    await group('Extensions').click()
    await expect(group('Extensions')).toHaveAttribute('aria-expanded', 'false')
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
    await expect(group('Extensions')).toHaveAttribute('aria-expanded', 'true')
    await expect(nav.locator('.library-link')).toHaveCount(0)
    await expect(nav.locator('.ic-review-count')).toHaveCount(0)
    await expect(waitingCount).toHaveCount(0)
    await shot('empty')
    await expect(nav.getByRole('group', { name: 'Daily' }).locator('.navlink')).toHaveCount(4)
    await expect(nav.locator('a[href="#/waiting-on"], a[href="#/pull-requests"]')).toHaveCount(0)
    await myTasks.click()
    await checkTaskView('Tasks')
    await expect(page).toHaveURL(/#\/tasks$/)
    await expect(page.getByRole('heading', { name: 'Add your first task' })).toBeVisible()
    await taskTab('Waiting on').click()
    await checkTaskView('Waiting on')
    await expect(page).toHaveURL(/#\/waiting-on$/)
    await expect(page.getByText('No open follow-ups or dependencies.')).toBeVisible()
    await taskTab('Pull requests').click()
    await checkTaskView('Pull requests')
    await expect(page).toHaveURL(/#\/pull-requests$/)
    await expect(pullTabs.getByRole('tab', { selected: true })).toContainText('My pull requests')
    await expect(page.getByLabel('Filter pull requests')).toBeVisible()
    await page.goBack()
    await checkTaskView('Waiting on')
    await page.goForward()
    await checkTaskView('Pull requests')
    await taskTab('Tasks').click()
    await checkTaskView('Tasks')
    await nav.locator('a.navlink[href="#/home"]').click()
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
    const task = page.locator('.eh-flag').getByText('Trace slow searches', { exact: true }).first()
    await expect(task).toBeVisible()
    await expect(reviews).toHaveText('2')
    await expect(waitingCount).toHaveText('2')
    await expect(myTasks).toHaveAttribute('aria-description', 'Waiting on: 2')
    await page.getByRole('button', { name: /^Waiting on/ }).click()
    await checkTaskView('Waiting on')
    await page.locator('.pq-wait').click()
    await page.getByLabel('Open full page').click()
    await expect(page).toHaveURL(/#\/tasks\/access$/)
    await expect(myTasks).toHaveAttribute('aria-current', 'page')
    await page.goBack()
    await checkTaskView('Waiting on')
    await page.setViewportSize({ width: 944, height: 854 })
    await page.goto(site + '?example&role=ic#/factory')
    await expect(nav.locator('a[href="#/factory"]')).toHaveAttribute('aria-current', 'page')
    await expect(nav.locator('.ic-sections')).toHaveCSS('border-top-width', '0px')
    await expect(group('Workspace')).toBeInViewport({ ratio: 1 })
    await expect(nav.locator('a[href="#/factory"]')).toBeInViewport({ ratio: 1 })
    await page.goto(site + '?example&role=ic#/home')
    await expect(task).toBeVisible()
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(nav.locator('a.navlink[href="#/factory"]')).toBeInViewport({ ratio: 1 })
    await expect(nav.locator('a.navlink[href="#/integrations"]')).toBeInViewport({ ratio: 1 })
    await expect(nav.getByRole('link', { name: 'Profile' })).toBeInViewport({ ratio: 1 })
    await group('Planning').click()
    await page.reload()
    await expect(group('Planning')).toHaveAttribute('aria-expanded', 'false')
    await expect(nav.locator('a.navlink[href="#/roadmap"]')).toHaveCount(0)
    await group('Planning').click()
    await reviews.click()
    await expect(page).toHaveURL(site + '?example&role=ic#/pull-requests?view=reviews')
    await checkTaskView('Pull requests')
    await expect(pullTabs.getByRole('tab', { selected: true })).toContainText('Review inbox')
    await expect(page.locator('.pq-title')).toHaveCount(2)
    await taskTab('Pull requests').press('Home')
    await checkTaskView('Tasks')
    await expect(taskTab('Tasks')).toBeFocused()
    await expect(page.locator('.cr-collection')).toContainText('Trace slow searches')
    await page.keyboard.press('ArrowRight')
    await checkTaskView('Waiting on')
    await expect(taskTab('Waiting on')).toBeFocused()
    await expect(page.locator('.pq-wait')).toContainText('Ask Maya for the staging dataset')
    await expect(page.locator('.pq-title')).toContainText('Cache index metadata')
    await page.keyboard.press('ArrowRight')
    await checkTaskView('Pull requests')
    await expect(taskTab('Pull requests')).toBeFocused()
    await expect(page.locator('.pq-title')).toHaveCount(3)
    const engineering = nav.getByRole('group', { name: 'Engineering' })
    await expect(engineering.getByRole('link')).toHaveText(['Services'])
    await engineering.getByRole('link', { name: 'Services' }).click()
    await page.locator('main a[href="#/metrics?view=dora"]').first().click()
    await expect(nav.locator('[aria-current=page]')).toHaveText('Services')
    await group('Engineering').click()
    await expect(group('Engineering')).toHaveAttribute('aria-current', 'location')
    await group('Engineering').click()
    await nav.locator('a.navlink[href="#/home"]').click()
    await expect(task).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 920 })
    await shot('home')
    await task.click()
    await expect(page.getByLabel('Open full page')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByText('Draft standup').click()
    await expect(page.getByText(/^Completed since /)).toBeVisible()
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 835 })
    await page.reload()
    await expect(task).toBeVisible()
    await shot('mobile')
    await page.setViewportSize({ width: 390, height: 650 })
    await page.getByRole('button', { name: 'Open navigation' }).click()
    await nav.locator('a.navlink[href="#/factory"]').scrollIntoViewIfNeeded()
    for (const route of ['home', 'tasks', 'factory', 'integrations'])
      await expect(nav.locator('a.navlink[href="#/' + route + '"]')).toBeInViewport({ ratio: 1 })
    await expect(nav.getByRole('link', { name: 'Profile' })).toBeInViewport({ ratio: 1 })
    await shot('ic-sidebar-mobile')
    for (const theme of ['Light', 'Dark']) {
      if (theme === 'Dark') await page.getByRole('button', { name: 'Open navigation' }).click()
      await nav.getByRole('link', { name: 'Profile', exact: true }).click()
      const appearance = page.getByRole('tablist', { name: 'Theme' })
      await appearance.getByRole('tab', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      await page.getByRole('button', { name: 'Open navigation' }).click()
      await myTasks.click()
      await expect(nav).not.toBeVisible()
      for (const name of ['Tasks', 'Waiting on', 'Pull requests']) {
        if (name !== 'Tasks') await taskTab(name).click()
        await checkTaskView(name)
        await expect(taskTabs).toBeInViewport({ ratio: 1 })
        const labels = taskTabs.locator('.ds-segment-label')
        await expect(labels).toHaveCount(3)
        assert.ok(
          await labels.evaluateAll((nodes) =>
            nodes.every((node) => node.clientWidth > 0 && node.scrollWidth <= node.clientWidth),
          ),
        )
        assert.ok(await page.locator('main > header').evaluate((el) => el.scrollWidth <= el.clientWidth))
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      await shot('ic-tasks-mobile-' + theme)
    }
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
    const navigate = (path) => page.locator('.navlink[href="#/' + path + '"]').click()
    await expect(reviews).toHaveText('2')
    await expect(waitingCount).toHaveText('1')
    await page.getByText('Handle empty result sets', { exact: true }).first().click()
    await checkTaskView('Pull requests')
    await expect(page.getByLabel('Filter pull requests')).toHaveValue('ic/repo#481')
    await page.reload()
    await expect(page.getByLabel('Filter pull requests')).toHaveValue('ic/repo#481')
    await expect(page.locator('.pq-title')).toHaveCount(1)
    await navigate('home')
    await page.getByRole('button', { name: /Review inbox/ }).click()
    await expect(page.locator('.pq-title').first()).toContainText('Handle empty result sets')
    await expect(page.locator('.pq-title a').first()).toHaveAttribute(
      'href',
      'https://github.com/ic/repo/pull/481',
    )
    await page.reload()
    await expect(page.locator('.pq-title')).toHaveCount(2)
    await page.getByLabel('Filter pull requests').fill('maya')
    await expect(page.locator('.pq-title')).toHaveCount(1)
    await page.getByText('My pull requests', { exact: true }).first().click()
    await expect(page.locator('.pq-title')).toHaveCount(3)
    await page.getByRole('button', { name: /Link task to ic\/repo#482/ }).click()
    await page.getByRole('option', { name: 'ic task' }).click()
    const graph = page.locator('.pq-actions a').first()
    await expect(graph).toBeVisible()
    await page.getByRole('button', { name: /CI · Checks failed/ }).click()
    await expect(page.getByText('Search integration tests', { exact: true })).toBeVisible()
    await shot('pulls')
    const knowledge = page.waitForResponse(
      (r) => r.url().endsWith('/workspaces/ic/search') && !!r.request().postDataJSON()?.knowledge,
    )
    await graph.click()
    assert.ok((await knowledge).ok(), 'Knowledge search accepts the IC workspace projection')
    await expect(
      page.getByText('ic/repo#482', { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible()
    await expect(page.getByText('ic task', { exact: true }).filter({ visible: true }).first()).toBeVisible()
    await shot('ic-graph')
    await myTasks.click()
    await checkTaskView('Tasks')
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: 'Command menu' }).fill('Go to Waiting on')
    await page.keyboard.press('Enter')
    await checkTaskView('Waiting on')
    await page.getByRole('button', { name: 'Follow up', exact: true }).click()
    await page.getByRole('button', { name: 'Create task', exact: true }).click()
    const reminder = 'Follow up on ic/repo#478'
    await expect(page.locator('.pq-wait')).toContainText(reminder)
    await expect(waitingCount).toHaveText('1')
    await page.reload()
    await expect(page.locator('.pq-wait')).toContainText(reminder)
    await expect(page.locator('.pq-title')).toHaveCount(0)
    await taskTab('Tasks').click()
    await checkTaskView('Tasks')
    await page.keyboard.press('Control+f')
    const search = page.getByLabel('Search this list')
    await expect(search).toBeFocused()
    await search.fill('no such task')
    await expect(page.getByRole('heading', { name: 'No matching records' })).toBeVisible()
    await search.press('Escape')
    await expect(page.locator('.cr-collection')).toContainText(reminder)
    await navigate('inbox')
    await expect(page.getByText(reminder, { exact: true }).first()).toBeVisible()
    await page.goto(site + '?role=ic#/pull-requests?view=reviews')
    await page.setViewportSize({ width: 390, height: 835 })
    await expect(page.locator('.pq-title')).toHaveCount(2)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await shot('review-mobile')
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.getByLabel('Switch role, currently IC').click()
    await page.locator('[data-role=em]').click()
    await expect(page.locator('.navlink[href="#/team"]')).toBeVisible()
    await expect(group('Extensions')).toHaveAttribute('aria-expanded', 'false')
    await expect(nav.locator('.library-link')).toBeVisible()
    await myTasks.click()
    await expect(page.locator('.cr-collection')).toContainText('personal task')
    await expect(taskTabs).toHaveCount(0)
    await page.locator('.navlink[href="#/integrations"]').click()
    await expect(page.locator('a[href="#/pull-requests"]')).toHaveCount(0)
    await expect(github).toContainText('Paused')
    await github.click()
    await expect(page.getByText('personal/repo', { exact: true })).toBeVisible()
    await expect(page.getByText('ic/repo', { exact: true })).toHaveCount(0)
    await page.goto(site + '?example&role=ic#/home')
    await page.getByText('Load delivery example', { exact: true }).click()
    await expect(page.locator('.ic-resume')).toContainText('Reduce query latency')
    await shot('resume')
    await page.getByRole('button', { name: 'Resume', exact: true }).click()
    await expect(page.locator('.ic-context')).toContainText('Production · Deployed')
    await page.getByRole('button', { name: /CI · Checks failed/ }).click()
    await expect(page.getByText('Search integration tests', { exact: true }).last()).toBeVisible()
    await shot('trace-preview')
    await page.getByLabel('Open full page').click()
    await expect(page.locator('.it-page .ic-context')).toContainText('bc21ada')
    const input = page.locator('.it-page').getByLabel('Next step')
    const next = 'Verify the query plan before lunch'
    await input.fill(next)
    await input.blur()
    await expect
      .poll(async () => (await get('ic-example/tasks/ic-query-latency')).checkpoint?.note)
      .toBe(next)
    await page.reload()
    await expect(input).toHaveValue(next)
    await shot('trace-page')
    await page.setViewportSize({ width: 390, height: 835 })
    await expect(page.locator('.it-page .ic-context')).toBeVisible()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await shot('trace-mobile')
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.locator('.it-page .ic-deploy').click()
    await expect(page).toHaveURL(/#\/deployments\/ic-query-release$/)
    await expect(nav.locator('[aria-current=page]')).toHaveText('Services')
    await expect(page.getByText('Query instrumentation', { exact: true }).first()).toBeVisible()
    await page.goBack()
    await page
      .locator('.it-page .ic-context')
      .getByText(/Query performance baseline/)
      .click()
    await expect(page).toHaveURL(/#\/documents\/ic-query-plan$/)
    await expect(page.getByText(/Compare the same search dataset/).first()).toBeVisible()
    await navigate('home')
    await expect(page.locator('.ic-resume')).toContainText(next)
    await page.getByText('Draft standup').click()
    await expect(page.getByText('Engineering activity', { exact: true })).toBeVisible()
    await expect(page.getByText(/Merged span-example/)).toBeVisible()
    await shot('standup')
    await page.getByRole('button', { name: 'Create document', exact: true }).click()
    await expect
      .poll(async () => (await get('ic-example')).data.items.some((r) => r.standupThrough > 0))
      .toBe(true)
    await page.reload()
    await page.getByText('Draft standup').click()
    await expect(page.getByText(/^Completed since /)).toBeVisible()
    await expect(page.getByText('Engineering activity', { exact: true })).toHaveCount(0)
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
