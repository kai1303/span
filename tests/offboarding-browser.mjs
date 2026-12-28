import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { newDeparture, checks, steps } from '../src/domains/people/offboarding/model.ts'
import { initialPlan } from '../src/domains/people/onboarding/model.ts'

await isolatedWorkspace(async () => {
  const host = 'http://127.0.0.1:5188'
  const api = host + '/api/v1/workspaces/personal'
  const today = dateKey(new Date())
  const manager = { ...draftItem('person'), title: 'Maya Lee' }
  const subject = {
    ...draftItem('person'),
    title: 'Alex Kim',
    role: 'Platform engineer',
    systemAccess: initialPlan().lists[1].slice(0, 2),
  }
  const linked = {
    ...draftItem('person'),
    title: 'Sam Carter',
    role: 'Backend engineer',
    systemAccess: initialPlan().lists[1].slice(0, 3),
    offboarding: {
      ...newDeparture(),
      lastDay: moveDay(today, 3),
      work: true,
      knowledge: true,
      owner: manager.id,
    },
  }
  const final = {
    ...draftItem('person'),
    title: 'Jordan Li',
    role: 'Designer',
    offboarding: { ...newDeparture(), lastDay: today, work: true, knowledge: true, inventory: true },
  }
  const git = linked.systemAccess[2]
  git.owner = manager.id
  git.done = true
  git.access = {
    status: 'Verified',
    level: 'Member',
    date: today,
    note: '',
    binding: { provider: 'GitHub', account: 'sample-account', target: 'sample/platform' },
  }
  const path = '/integrations/access/' + linked.id
  const post = async (path, data, revision = 1, method = 'POST') =>
    fetch(api + path, {
      method,
      headers: { 'If-Match': '"' + revision + '"', 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  const seed = await post('/imports', { items: [manager, subject, linked, final], descriptions: {} }, 0)
  assert.equal(seed.status, 200, await seed.text())
  const grant = { system: git.title, owner: git.owner, level: git.access.level, binding: git.access.binding }
  const body = { grant, person: linked.title, version: 0 }
  assert.equal((await post(path, { ...body, action: 'Grant' })).status, 422)
  assert.equal((await post(path, { ...body, action: 'Revoke' })).status, 409)
  const evidence = { system: 'GitHub', outcome: 'Removed', date: today, note: 'Synthetic' }
  const spoof = await post(
    '/people/' + linked.id,
    { offboarding: { ...linked.offboarding, removals: [evidence] } },
    1,
    'PATCH',
  )
  assert.equal(spoof.status, 422, await spoof.text())
  assert.equal((await post(path, { ...body, action: 'ReviewRemoval' })).status, 202)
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
    page.setDefaultTimeout(5500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const base = 'http://127.0.0.1:5309/?role=em#/'
    const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
    const click = (name) => btn(name).click()
    const tab = (name) => page.getByRole('tab', { name, exact: true }).click()
    const dialog = page.getByRole('dialog').first()
    const journey = dialog.getByRole('list', { name: 'Offboarding stages' })
    const stages = journey.locator('.ob-stage-toggle')
    const expanded = journey.locator('.ob-stage-toggle[aria-expanded="true"]')
    async function checkJourney(index) {
      await expect(stages).toHaveCount(steps.length)
      await expect(expanded).toHaveCount(index === steps.length ? 0 : 1)
      await expect(journey.locator('[data-stage="past"]')).toHaveCount(index)
      if (index < steps.length) {
        await expect(expanded).toContainText(steps[index])
        await expect(expanded).toHaveAttribute('aria-current', 'step')
        await expect(expanded).toContainText('Current')
      } else await expect(journey.locator('[aria-current="step"]')).toHaveCount(0)
    }
    const save = async (name) => {
      await dialog.getByRole('button', { name, exact: true }).click()
      await expect(dialog).toHaveCount(0)
    }
    const mark = async (name) => dialog.getByRole('checkbox', { name, exact: true }).click()
    const shot = async (name) => {
      if (process.env.CAPTURE) {
        await page.mouse.move(1, 1)
        await page.screenshot({
          path: process.env.CAPTURE + '/onboarding-' + name + '.png',
          animations: 'disabled',
        })
      }
    }
    const review = 'Review offboarding for ' + subject.title
    await page.goto(base + 'team/' + subject.id + '?tab=access')
    await page.getByText('Start offboarding', { exact: true }).click()
    await checkJourney(0)
    await expect(journey.getByRole('checkbox').first()).toBeDisabled()
    await btn('Reorder ' + checks.knowledge).press('ArrowUp')
    await expect(journey.getByRole('checkbox').first()).toHaveAccessibleName(checks.knowledge)
    await click(/^Last working day/)
    const input = page.getByLabel('Type last working day', { exact: true })
    await input.fill(today)
    await input.press('Enter')
    await save('Start offboarding')
    await page.reload()
    await expect(btn(review)).toBeVisible()
    await shot('offboarding')
    const outbox = '/outbound/' + subject.id
    const mailResponse = await fetch(api + outbox)
    assert.equal(mailResponse.status, 200)
    const mail = await mailResponse.json()
    assert.equal(mail.departures.length, 1)
    const employeeMail = mail.departures[0]
    assert.equal(employeeMail.departure, 'letter')
    assert.ok(employeeMail.preview.description.includes(subject.title))
    assert.ok(employeeMail.preview.description.includes(today))
    assert.ok(!employeeMail.preview.description.includes(subject.systemAccess[0].title))
    await click(review)
    await click('Offboarding letter')
    const email = page.getByLabel('Employee email', { exact: true })
    await email.fill('alex@example.org')
    const href = await page.getByRole('link', { name: 'Open mail app' }).getAttribute('href')
    assert.equal(new URL(href).pathname, 'alex@example.org')
    assert.equal(new URL(href).searchParams.get('subject'), employeeMail.preview.title)
    await click('Back to plan')
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    const sent = []
    mail.gmail = 'em@example.org'
    await page.route('**' + outbox, async (route) => {
      const req = route.request()
      if (req.method() === 'GET') return route.fulfill({ headers: { etag: '"2"' }, json: mail })
      const cmd = req.postDataJSON()
      sent.push(cmd)
      const id = 'test-' + sent.length
      mail.jobs.unshift({
        id,
        provider: 'gmail',
        departure: cmd.departure,
        target: cmd.target,
        phase: 'sent',
        message: '',
      })
      mail.version++
      return route.fulfill({ status: 202, json: { id, url: null } })
    })
    const outboundPosts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/outbound/')) outboundPosts.push(req.url())
    })
    await click(review)
    await expect(btn('Offboarding letter')).toBeEnabled()
    await checkJourney(0)
    await expect(journey.getByRole('checkbox').first()).toHaveAccessibleName(checks.knowledge)
    await btn('Reorder ' + checks.work).press('ArrowUp')
    await expect(journey.getByRole('checkbox').first()).toHaveAccessibleName(checks.work)
    await shot('departure-messages')
    await stages.nth(2).press('Enter')
    await expect(expanded).toHaveCount(2)
    await expect(dialog.getByRole('checkbox', { name: 'Confirm departure' })).toHaveCount(0)
    const finalTasks = journey.getByRole('list', { name: 'Final review tasks' })
    await btn('Reorder ' + checks.exit).press('ArrowUp')
    await expect(finalTasks.getByRole('checkbox').first()).toHaveAccessibleName(checks.exit)
    await click('Expand all stages')
    await expect(expanded).toHaveCount(3)
    await click('Collapse all stages')
    await expect(expanded).toHaveCount(0)
    await stages.first().click()
    await checkJourney(0)
    await click('Offboarding letter')
    await email.fill('alex@example.org,another@example.org')
    await expect(btn('Authorize & send')).toBeDisabled()
    await email.fill('alex@example.org')
    await shot('departure-letter')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(btn('Authorize & send')).toBeInViewport()
    await shot('departure-letter-mobile')
    await page.setViewportSize({ width: 1440, height: 960 })
    await click('Authorize & send')
    await expect(page.getByText('Sent · alex@example.org').last()).toBeVisible()
    await click('Back to plan')
    await expect(btn('Access removal request')).toHaveCount(0)
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0].preview, employeeMail.preview)
    assert.equal(sent[0].confirmSend, 'alex@example.org')
    await mark(checks.work)
    await expect(expanded).toContainText('1/2')
    const handover = journey.getByRole('list', { name: 'Handover tasks' })
    await btn('Reorder ' + checks.work).dragTo(btn('Reorder ' + checks.knowledge))
    await expect(handover.getByRole('checkbox').last()).toHaveAccessibleName(checks.work)
    await expect(handover.getByRole('checkbox').last()).toBeChecked()
    await shot('task-order')
    const stored = (await (await fetch(api)).json()).data.items.find((r) => r.id === subject.id).offboarding
    assert.equal(stored.work, false)
    assert.deepEqual(stored.taskOrder, ['knowledge', 'work', 'exit', 'equipment'])
    await stages.first().click()
    await stages.first().click()
    await expect(dialog.getByRole('checkbox', { name: checks.work })).toBeChecked()
    await dialog.getByRole('checkbox', { name: checks.knowledge }).press('Space')
    await checkJourney(1)
    await expect(expanded).toBeFocused()
    await expect(expanded).toContainText('0/3')
    await expect(dialog.getByRole('link', { name: 'Review access' })).toHaveCount(0)
    await expect(dialog).toContainText('0 reviewed · 2 pending')
    await save('Save progress')
    await click(review)
    await checkJourney(1)
    await shot('inline-systems')
    await mark(checks.inventory)
    await expect(expanded).toContainText('1/3')
    const first = 'Review removal for ' + subject.systemAccess[0].title
    const second = 'Review removal for ' + subject.systemAccess[1].title
    const note = dialog.getByRole('textbox', { name: 'Verification note' })
    const verified = 'Confirmed removal with system owner'
    await btn(first).press('Enter')
    await expect(btn('Record verification')).toBeDisabled()
    await note.fill(verified)
    await expect(btn('Save progress')).toBeDisabled()
    await shot('inline-manual')
    const grips = journey.getByRole('button', { name: /^Reorder / })
    const emailGrip = btn('Reorder Work email')
    await emailGrip.press('ArrowDown')
    await expect(grips.first()).toHaveAccessibleName('Reorder Slack')
    await expect(note).toHaveValue(verified)
    await expect(dialog.getByRole('checkbox', { name: checks.inventory })).toBeChecked()
    await click(second)
    await expect(btn(first)).toHaveAttribute('aria-expanded', 'false')
    await expect(btn(first)).toContainText('Draft')
    await expect(note).toHaveValue('')
    await note.fill('Check with owner')
    await click('Discard draft')
    await click(first)
    await expect(note).toHaveValue(verified)
    await click('Record verification')
    await expect(btn(first)).toContainText('Removed')
    await expect(btn('Edit system')).toHaveCount(0)
    await expect(btn('Remove system')).toHaveCount(0)
    await expect(dialog).toContainText('1 reviewed · 1 pending')
    await expect(dialog.getByRole('checkbox', { name: checks.inventory })).toBeChecked()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await click(second)
    await click(/^Removal result/)
    await page.getByRole('option', { name: 'No access', exact: true }).click()
    await note.fill('No account or invitation found')
    await shot('inline-second')
    await page.setViewportSize({ width: 320, height: 760 })
    await expect(btn('Record verification')).toBeEnabled()
    assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1440, height: 960 })
    await click('Record verification')
    await checkJourney(2)
    await save('Save progress')
    await page.reload()
    await click(review)
    await checkJourney(2)
    await expect(stages.nth(1)).toContainText('3/3')
    await expect(finalTasks.getByRole('checkbox').first()).toHaveAccessibleName(checks.exit)
    await shot('final-journey')
    await stages.nth(1).click()
    await expect(grips.first()).toHaveAccessibleName('Reorder Slack')
    await emailGrip.dragTo(btn('Reorder Slack'))
    await expect(grips.first()).toHaveAccessibleName('Reorder Work email')
    await page.reload()
    await checkJourney(2)
    await stages.nth(1).click()
    await expect(grips.first()).toHaveAccessibleName('Reorder Work email')
    await expect(btn(first)).toContainText('Removed')
    await expect(btn(second)).toContainText('No access')
    await expect(dialog.getByRole('checkbox', { name: checks.inventory })).toBeChecked()
    await shot('reorder')
    await stages.nth(1).click()
    await mark(checks.equipment)
    await mark(checks.exit)
    await mark('Confirm departure')
    await stages.nth(1).click()
    await click('Add system')
    await expect(btn('Complete offboarding')).toBeDisabled()
    const systemName = journey.getByRole('textbox', { name: 'System name' })
    await systemName.fill('VPN')
    await click(/^Access owner/)
    await page.getByRole('option', { name: manager.title, exact: true }).click()
    await journey.getByRole('textbox', { name: 'Access level', exact: true }).fill('Engineering')
    await expect(btn('Approve and grant')).toHaveCount(0)
    await shot('add-system')
    await click('Save system')
    await checkJourney(1)
    const vpn = btn('Review removal for VPN')
    await expect(vpn).toHaveAttribute('aria-expanded', 'true')
    await expect(dialog.getByRole('checkbox', { name: checks.inventory })).not.toBeChecked()
    await expect(dialog).toContainText('2 reviewed · 1 pending')
    const reopened = (await (await fetch(api)).json()).data.items.find((r) => r.id === subject.id)
    assert.equal(reopened.offboarding.inventory, false)
    assert.equal(reopened.offboarding.removals.length, 2)
    assert.equal(reopened.offboarding.equipment, false)
    await mark(checks.inventory)
    await click('Edit system')
    await expect(systemName).toHaveValue('VPN')
    await systemName.fill('Slack')
    await expect(btn('Save system')).toBeDisabled()
    await systemName.fill('Office VPN')
    await journey.getByRole('textbox', { name: 'Access level', exact: true }).fill('Read only')
    await shot('edit-system')
    await click('Save system')
    const office = btn('Review removal for Office VPN')
    await expect(office).toHaveAttribute('aria-expanded', 'true')
    await expect(office).toContainText('Read only')
    await expect(dialog.getByRole('checkbox', { name: checks.inventory })).not.toBeChecked()
    await click('Remove system')
    await expect(dialog).toContainText('Office VPN from Alex Kim')
    await shot('remove-system')
    await click('Keep system')
    await note.fill('Owner confirmed VPN access removal')
    await click('Record verification')
    await expect(office).toContainText('Removed')
    await mark(checks.inventory)
    await checkJourney(2)
    await expect(dialog.getByRole('checkbox', { name: checks.equipment })).toBeChecked()
    await expect(dialog.getByRole('checkbox', { name: 'Confirm departure' })).not.toBeChecked()
    await mark('Confirm departure')
    await save('Complete offboarding')
    assert.equal(sent.length, 1)
    await tab('Completed')
    await expect(btn(/^Alex Kim Completed/)).toBeVisible()
    const employee = (await (await fetch(api)).json()).data.items.find((r) => r.id === subject.id)
    assert.equal(employee.offboarding.completed, today)
    assert.equal(employee.offboarding.removals.length, 3)
    await click(/^Alex Kim Completed/)
    await checkJourney(steps.length)
    await click('Expand all stages')
    await expect(journey.getByRole('checkbox')).toHaveCount(5)
    for (const box of await journey.getByRole('checkbox').all()) await expect(box).toBeDisabled()
    await expect(grips).toHaveCount(0)
    await expect(handover.getByRole('checkbox').first()).toHaveAccessibleName(checks.knowledge)
    await expect(dialog).toContainText('3 reviewed · 0 pending')
    await expect(btn('Add system')).toHaveCount(0)
    await expect(btn(second)).toContainText('No access')
    await click(first)
    await expect(dialog).toContainText(verified)
    await expect(btn('Record verification')).toHaveCount(0)
    await shot('completed-journey')
    await click('Cancel')
    await page.goto(base + 'team')
    await expect(page.getByRole('row').filter({ hasText: 'Sam Carter' }).first()).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: 'Alex Kim' })).toHaveCount(0)
    // Simulate a successful preflight and a provider that cannot confirm the removal.
    let version = 0
    const jobs = []
    await page.route('**' + path, async (route) => {
      const req = route.request()
      const headers = { etag: '"1"' }
      if (req.method() === 'GET') return route.fulfill({ headers, json: { jobs, version } })
      const cmd = req.postDataJSON()
      assert.equal(cmd.action, version ? 'Revoke' : 'ReviewRemoval')
      assert.deepEqual(cmd.grant, grant)
      jobs.unshift({
        action: cmd.action,
        grant,
        at: Date.now(),
        message: version ? 'Removal needs review.' : '',
        result: version ? 'Review' : 'Granted',
      })
      version += 2
      return route.fulfill({ status: 202, headers, json: { version: version - 1 } })
    })
    await page.goto(base + 'offboarding/' + linked.id)
    await checkJourney(1)
    await click('Review removal for GitHub')
    await expect(btn('Approve and remove')).toHaveCount(0)
    await click('Check membership')
    await expect(btn('Approve and remove')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(journey).toContainText('sample-account')
    await btn('Approve and remove').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('inline-provider')
    await click('Approve and remove')
    await expect(btn('Cancel')).toBeDisabled()
    await expect(dialog).toContainText('Removal needs review.')
    await expect(btn('Approve and remove')).toHaveCount(0)
    assert.equal(version, 4)
    await expect(dialog).toContainText('0 reviewed · 3 pending')
    await click('Cancel')
    await page.goto(base + 'team/' + linked.id + '?tab=access')
    await click('Review removal for GitHub')
    await expect(dialog).toContainText('Removal needs review.')
    await click('Cancel')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(base + 'offboarding/' + linked.id)
    await expect(dialog).toContainText('Access removal')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await checkJourney(1)
    await click('Review removal for GitHub')
    await expect(dialog).toContainText('Removal needs review.')
    await btn('Check membership').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot('offboarding-mobile')
    await page.setViewportSize({ width: 320, height: 760 })
    await click('Expand all stages')
    await expect(expanded).toHaveCount(steps.length)
    assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.goto(base + 'offboarding/' + final.id)
    await checkJourney(2)
    await stages.nth(1).click()
    await expect(dialog).toContainText('0 systems')
    await click('Add system')
    await systemName.fill('Source control')
    await click(/^Access integration/)
    await page.getByRole('option', { name: 'GitHub', exact: true }).click()
    await page.getByLabel('Organization/team slug').fill('sample/platform')
    await expect(btn('Save system')).toBeDisabled()
    assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Discard')
    await expect(btn('Add system')).toBeFocused()
    await click('Add system')
    await expect(systemName).toHaveValue('')
    await systemName.fill('Wiki')
    await click('Save system')
    await checkJourney(1)
    await expect(btn('Review removal for Wiki')).toHaveAttribute('aria-expanded', 'true')
    await mark(checks.inventory)
    await click('Remove system')
    assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Remove from list')
    await expect(journey).toContainText('0 systems')
    await expect(dialog.getByRole('checkbox', { name: checks.inventory })).not.toBeChecked()
    await page.reload()
    await checkJourney(1)
    await expect(journey).toContainText('0 systems')
    assert.equal(version, 4)
    assert.equal(outboundPosts.length, 1)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.httpServer.close()
  }
})
