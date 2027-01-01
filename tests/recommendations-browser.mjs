import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { deliverySample } from './forecast-fixture.mjs'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { isolatedWorkspace } from './rest-fixture.mjs'

// Only the disposable API receives writes. Graph input is synthetic.
await isolatedWorkspace(async (_, database) => {
  const server = await preview({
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
    const context = await browser.newContext({
      viewport: { width: 1280, height: 820 },
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    const writes = [],
      errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (r.method() !== 'GET' && !r.url().endsWith('/imports') && !r.url().endsWith('/notification-reads'))
        writes.push(r)
    })
    const base = 'http://127.0.0.1:5297/'
    const panel = page.getByRole('region', { name: 'Daily briefing' })
    const dialog = page.getByRole('dialog', { name: 'Review action' })
    const review = (scope = panel) =>
      scope.getByRole('button', { name: 'Review action', exact: true }).click()
    const approve = dialog.getByRole('button', { name: /Approve &/ })
    const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true })
    const risk = panel.getByRole('button', { name: /Risk Provider certification pending/ })
    const shot = async (name) => {
      if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/exec-' + name + '.png' })
    }
    const api = base + 'api/v1/workspaces/'
    const read = async (space) => (await (await context.request.get(api + space)).json()).data.items
    await page.goto(base + '?example&role=em#/home')
    await risk.click()
    await expect(panel).toContainText('Suggested action')
    await review()
    await expect(cancel).toBeFocused()
    await expect(dialog).toContainText('Current date')
    await shot('desktop')
    await cancel.click()
    await review()
    await page.setViewportSize({ width: 320, height: 700 })
    await shot('mobile')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await expect(approve).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.setViewportSize({ width: 1280, height: 820 })
    await review()
    const peer = await context.newPage()
    peer.setDefaultTimeout(5000)
    await peer.goto(base + '?example&role=em#/home')
    const second = peer.getByRole('region', { name: 'Daily briefing' })
    await second.getByRole('button', { name: /Risk Provider certification pending/ }).click()
    await review(second)
    assert.equal(writes.length, 0)
    const before = await read('example')
    await approve.click()
    await expect(dialog).toHaveCount(0)
    assert.equal(writes.length, 1)
    assert.equal(writes[0].method(), 'PATCH')
    assert.ok(writes[0].url().endsWith('/risks/processor'))
    assert.ok(writes[0].headers()['if-match'])
    const demo = before.find((r) => r.id === 'stand').start
    assert.deepEqual(writes[0].postDataJSON(), { target: demo })
    const after = await read('example')
    assert.equal(after.length, before.length)
    assert.equal(after.find((r) => r.id === 'processor').target, demo)
    await expect(peer.getByRole('button', { name: /Approve &/ })).toBeDisabled()
    await peer.close()
    await page.goto(base + '?example&role=em#/inbox/%40briefing')
    await risk.click()
    await review()
    await expect(dialog).toContainText('Span Calendar')
    await shot('calendar')
    await approve.click()
    await expect(panel.getByRole('button', { name: 'Open meeting' })).toBeVisible()
    assert.equal(writes.length, 2)
    assert.equal(writes[1].method(), 'POST')
    assert.ok(writes[1].url().endsWith('/meetings'))
    const event = (await read('example')).find((r) => r.id === writes[1].postDataJSON().id)
    assert.equal(event.sourceId, 'processor')
    assert.equal(event.minutes, 15)
    await page.goto(base + '?example&role=em#/home')
    await risk.click()
    await expect(panel.getByRole('button', { name: 'Open meeting' })).toBeVisible()
    const today = dateKey(new Date())
    const records = [
      item('person', 'p', 'Maya'),
      item('project', 'project', 'Migration'),
      item('decision', 'd1', 'Enable retries', { status: 'Completed', rationale: 'For testing.' }),
      item('decision', 'd2', 'Disable retries', { status: 'Completed', rationale: 'Production policy.' }),
      item('commitment', 'c', 'Send rollout notes', { target: moveDay(today, -1) }),
    ]
    const imported = await context.request.post(api + 'personal/imports', {
      headers: { 'If-Match': '"0"' },
      data: { items: records, descriptions: {} },
    })
    assert.equal(imported.status(), 200, await imported.text())
    let claims = [
      proof('one', 'Payments', 'project', 'blocked by', 'Certification', 'risk', {
        relation: 'blockedBy',
        pattern: undefined,
      }),
    ]
    await page.route('**/ai-sync/knowledge/timeline', (r) => r.fulfill({ json: claims }))
    await page.goto(base + '?role=em#/home')
    const blocker = panel.locator('.mg-main').getByRole('button', { name: /Payments is blocked/ })
    await blocker.click()
    await review()
    claims = []
    await approve.click()
    await expect(blocker).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
    assert.equal(writes.length, 2)
    await panel.getByRole('button', { name: /Decision conflict/ }).click()
    await review()
    await expect(approve).toBeDisabled()
    await dialog.getByRole('button', { name: /Decision to cancel/ }).click()
    await page.getByRole('option', { name: /Enable retries/ }).click()
    await shot('decision')
    await approve.click()
    await expect(panel.getByRole('button', { name: /Decision conflict/ })).toHaveCount(0)
    assert.deepEqual(writes[2].postDataJSON(), { status: 'Canceled' })
    const decisions = await read('personal')
    assert.equal(decisions.find((r) => r.id === 'd1').status, 'Canceled')
    assert.equal(decisions.find((r) => r.id === 'd2').status, 'Completed')
    await panel.getByRole('button', { name: /Commitment Send rollout notes/ }).click()
    await review()
    await approve.click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(writes[3].postDataJSON(), { target: moveDay(today, 1) })
    assert.equal((await read('personal')).find((r) => r.id === 'c').target, moveDay(today, 1))
    await page.goto(base + '?role=em#/knowledge')
    const quality = page.getByRole('region', { name: 'Knowledge quality' })
    await page.getByRole('tab', { name: 'Quality' }).click()
    await quality.getByRole('button', { name: /Migration Missing owner/ }).click()
    await review(quality)
    await expect(approve).toBeDisabled()
    await dialog.getByRole('button', { name: /New owner/ }).click()
    await page.getByRole('option', { name: /Maya/ }).click()
    await approve.click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(writes[4].postDataJSON(), { owner: 'p' })
    assert.equal((await read('personal')).find((r) => r.id === 'project').owner, 'p')
    // Synthetic sync transport for reviewing a disputed statement.
    const conflict = proof('two', 'Platform Team', 'team', 'is part of', 'Product', 'department', {
      conflict: true,
      approved: false,
      definition: { status: 'certified', builtin: 'partOf' },
    })
    const similar = ['Billing API', 'Billings API'].map((name, i) =>
      proof('peer-' + i, 'Platform Team', 'team', 'maintains', name, 'api'),
    )
    let dismissed = false,
      receipt,
      version = 8
    await page.route('**/personal/ai-sync', (r) =>
      r.fulfill({
        json: {
          version,
          knowledge: {
            actions: receipt ? [receipt] : [],
            claims: dismissed ? similar : [conflict, ...similar],
            available: [],
            selection: null,
          },
        },
      }),
    )
    await page.route('**/personal/ai-sync/knowledge/claims/two', (r) => {
      dismissed = true
      receipt = {
        id: ++version,
        key: r.request().headers()['x-span-action'],
        at: Date.now(),
        field: 'claim',
        record: 'two',
        label: 'Platform Team → Product',
        before: 'Pending',
        after: 'Dismissed',
      }
      return r.fulfill({ json: {} })
    })
    await page.route('**/personal/ai-sync/knowledge/restorations', (r) => {
      dismissed = false
      version++
      receipt = { ...receipt, undone: Date.now(), record: null, label: null }
      return r.fulfill({ json: {} })
    })
    await quality.getByRole('button', { name: 'Refresh knowledge' }).click()
    await quality.getByRole('button', { name: /Platform Team Conflicting evidence/ }).click()
    await review(quality)
    await expect(approve).toBeDisabled()
    await dialog.getByRole('button', { name: /Claim to dismiss/ }).click()
    await page.getByRole('option', { name: /Platform Team/ }).click()
    await approve.click()
    await expect(quality.getByRole('button', { name: /Platform Team Conflicting evidence/ })).toHaveCount(0)
    assert.equal(writes.length, 6)
    assert.equal(writes[5].headers()['x-sync-version'], '8')
    assert.deepEqual(writes[5].postDataJSON(), { approve: false })
    await quality.getByRole('button', { name: /Possible duplicate/ }).click()
    await review(quality)
    await approve.click()
    const comparison = page.getByRole('dialog', { name: 'Connection comparison' })
    await expect(comparison).toContainText('Platform Team · Shared')
    await comparison.getByRole('button', { name: 'Done' }).click()
    assert.equal(writes.length, 7)
    assert.ok(writes[6].url().endsWith('/action-comparisons'))
    claims = [
      proof('block', 'Migration', 'project', 'blocked by', 'Certification', 'risk', {
        relation: 'blockedBy',
        pattern: undefined,
        subjectId: 'project',
      }),
    ]
    await page.goto(base + '?role=em#/home')
    await panel
      .locator('.mg-main')
      .getByRole('button', { name: /Migration is blocked/ })
      .click()
    await review()
    await expect(dialog).toContainText('Medium')
    await approve.click()
    await expect(dialog).toHaveCount(0)
    assert.equal(writes.length, 8)
    const registered = writes[7].postDataJSON()
    assert.equal(registered.kind, 'risk')
    assert.equal(registered.projectId, 'project')
    assert.equal(registered.target, today)
    assert.ok((await read('personal')).some((r) => r.id === registered.id))
    assert.ok(writes.every((r) => !r.url().includes('/tasks')))
    execFileSync(process.execPath, ['server/outcome-job.mjs'], {
      env: { ...process.env, WORKSPACE_TEST_DB: database },
      timeout: 15000,
    })
    await page.reload()
    await panel.getByRole('link', { name: 'Action history' }).click()
    const log = page.getByRole('region', { name: 'Action history' })
    await expect(log).toContainText('Created commitment')
    await expect(log).not.toContainText('Check outcomes')
    await expect(log).not.toContainText('Last background check')
    const historyItem = (text) => log.getByRole('article').filter({ hasText: text }).first()
    await expect(historyItem('Migration is blocked')).toContainText('Created risk')
    await expect(historyItem('Send rollout notes')).toContainText('Delivery date')
    await expect(historyItem('Enable retries')).toContainText('Completed → Canceled')
    await expect(historyItem('Owner · Unassigned')).toContainText('Maya')
    await expect(historyItem('Platform Team → Product')).toContainText('Dismissed')
    const blockerEntry = historyItem('Migration is blocked')
    await blockerEntry.getByRole('button', { name: 'View evidence' }).click()
    await expect(blockerEntry).toContainText('Slack · engineering')
    await blockerEntry.getByRole('button', { name: 'Hide evidence' }).click()
    await shot('history')
    await page.setViewportSize({ width: 360, height: 760 })
    await shot('history-mobile')
    assert.ok(await log.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1280, height: 820 })
    const undo = async (text) => {
      await historyItem(text).getByRole('button', { name: 'Undo', exact: true }).click()
      await page.getByRole('button', { name: 'Confirm undo' }).click()
      await expect(page.getByRole('dialog', { name: 'Undo action' })).toBeHidden()
      await expect(log).toBeVisible()
    }
    await historyItem('Send rollout notes').getByRole('button', { name: 'Undo', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.equal(writes.length, 8)
    await undo('Platform Team → Product')
    assert.equal(writes[8].headers()['x-sync-version'], '9')
    assert.deepEqual(writes[8].postDataJSON(), { id: 9 })
    assert.equal(dismissed, false)
    await expect(historyItem('Claim · Pending')).toContainText('Undone')
    await undo('Send rollout notes')
    await expect(
      log.getByRole('article').filter({ hasText: 'Send rollout notes' }).filter({ hasText: 'Undone' }),
    ).toHaveCount(1)
    assert.equal((await read('personal')).find((r) => r.id === 'c').target, moveDay(today, -1))
    await undo('Enable retries')
    assert.equal((await read('personal')).find((r) => r.id === 'd1').status, 'Completed')
    await undo('Migration is blocked')
    assert.ok(!(await read('personal')).some((r) => r.id === registered.id))
    await undo('Owner · Unassigned')
    assert.ok(!(await read('personal')).find((r) => r.id === 'project').owner)
    await page.reload()
    await expect(log.getByRole('article').filter({ hasText: 'Undone' })).toHaveCount(5)
    await page.goto(base + '?example&role=em#/home')
    await risk.click()
    await expect(panel).toContainText('Potential impact')
    await panel.getByRole('button', { name: 'Show paths' }).click()
    await expect(panel).toContainText('puts at risk Payment migration')
    await panel.getByRole('button', { name: 'Hide paths' }).click()
    const choose = panel.getByRole('button', { name: /Recovery action/ })
    await choose.click()
    await page.getByRole('option', { name: /Reschedule delivery · Send the launch forecast/ }).click()
    await shot('impact')
    await page.setViewportSize({ width: 360, height: 760 })
    await choose.scrollIntoViewIfNeeded()
    await shot('impact-mobile')
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1280, height: 820 })
    const original = before.find((r) => r.id === 'update').target
    const count = writes.length
    await review()
    await expect(dialog).toContainText('Send the launch forecast to Product')
    assert.equal(writes.length, count)
    await approve.click()
    await expect(dialog).toHaveCount(0)
    assert.equal(writes.length, count + 1)
    assert.ok(writes.at(-1).url().endsWith('/commitments/update'))
    assert.equal((await read('example')).find((r) => r.id === 'update').target, moveDay(demo, 1))
    await panel.getByRole('link', { name: 'Action history' }).click()
    await undo('Send the launch forecast to Product')
    await expect(
      log
        .getByRole('article')
        .filter({ hasText: 'Send the launch forecast to Product' })
        .filter({ hasText: 'Undone' }),
    ).toHaveCount(1)
    assert.equal((await read('example')).find((r) => r.id === 'update').target, original)
    await page.goBack()
    await panel.getByRole('button', { name: /Show all/ }).click()
    await panel.getByRole('button', { name: /Risk Elevated checkout latency/ }).click()
    await expect(panel).toContainText('Recorded cause')
    await expect(panel).toContainText('v2.51.0')
    await shot('incident')
    const sample = deliverySample(today)
    const seeded = await context.request.post(api + 'ic/imports', {
      headers: { 'If-Match': '"0"' },
      data: { items: sample, descriptions: {} },
    })
    assert.equal(seeded.status(), 200, await seeded.text())
    claims = []
    await page.goto(base + '?role=ic#/home')
    await panel.getByRole('button', { name: /Checkout migration.*Forecast/ }).click()
    const beforeReview = writes.length
    await review()
    await expect(dialog).toContainText('Delivery review')
    assert.equal(writes.length, beforeReview)
    await approve.click()
    await expect(dialog).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Open meeting' })).toBeVisible()
    assert.equal(writes.length, beforeReview + 1)
    assert.ok(writes.at(-1).url().endsWith('/ic/meetings'))
    const workspace = await read('ic')
    assert.equal(workspace.find((r) => r.kind === 'meeting').sourceId, 'rollout')
    assert.equal(workspace.find((r) => r.id === 'rollout').target, sample[0].target)
    await panel.getByRole('link', { name: 'Action history' }).click()
    await expect(historyItem('Delivery review')).toContainText('Created calendar entry')
    await undo('Delivery review')
    await expect(log).toContainText('Undone · Created calendar entry')
    assert.ok(!(await read('ic')).some((r) => r.kind === 'meeting'))
    assert.deepEqual(errors, [])
    console.log(
      'Brave verified cancel, mobile, stale previews, withdrawn evidence, risk dates, calendar, decisions, commitments, owner, duplicate comparison, risk registration and simulated claim dismissal, follow-up evidence and five undo operations after reload, impact paths, incident cause and approved delivery recovery and forecast review with undo. No tasks created.',
    )
  } finally {
    await browser.close()
    await server.close()
  }
})
