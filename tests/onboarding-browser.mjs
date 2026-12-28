import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { dateKey, moveDay } from '../src/design-system/dates.ts'
import { initialPlan, stages } from '../src/domains/people/onboarding/model.ts'
import { newPosition, newCandidate, move } from '../src/domains/hiring/model.ts'

await isolatedWorkspace(async () => {
  const server = await preview({
    build: { outDir: process.env.OB_DIST ?? 'dist' },
    preview: {
      host: '127.0.0.1',
      port: 5309,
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const endpoint = 'http://127.0.0.1:5188/api/v1/workspaces/example'
    const today = dateKey(new Date())
    const job = { ...newPosition(), title: 'Platform engineer' }
    const offer = {
      ...move(newCandidate(today, job.id), 'Offer', today),
      title: 'Avery Chen',
      body: 'Private note',
    }
    offer.candidate.offers = [
      {
        kind: 'Draft',
        day: today,
        visit: 1,
        compensation: 'USD 140,000 per year',
        start: moveDay(today, 14),
        deadline: moveDay(today, 5),
      },
      { kind: 'Sent', day: today, visit: 1 },
    ]
    const manager = { ...draftItem('person'), title: 'Maya Lee', role: 'Engineering manager' }
    const examples = ['Jordan Li', 'Ella Nguyen', 'Sam Davis', 'Morgan Ortiz', 'Amir Khan'].map(
      (title, i) => {
        const onboarding = initialPlan()
        onboarding.stage = i + 1
        onboarding.start = moveDay(today, [1, 0, -2, -17, -56][i])
        onboarding.lists.forEach((tasks, step) =>
          tasks.forEach((t, n) => {
            t.owner = manager.id
            t.done = step < i + 1 || (step === i + 1 && i % 2 === 0 && !n)
            if (t.access && t.done) t.access = { level: 'Member', status: 'Verified', date: today, note: '' }
          }),
        )
        return {
          ...draftItem('person'),
          title,
          role: ['Backend engineer', 'Designer', 'iOS engineer', 'Product manager', 'Frontend engineer'][i],
          onboarding,
        }
      },
    )
    const seed = await page.request.post(endpoint + '/imports', {
      headers: { 'If-Match': '"0"' },
      data: { items: [job, manager, offer, ...examples], descriptions: {} },
    })
    assert.equal(seed.status(), 200, await seed.text())
    const base = 'http://127.0.0.1:5309/?example&role=em#/'
    const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
    const click = (name) => btn(name).click()
    const tab = (name) => page.getByRole('tab', { name, exact: true }).click()
    const option = (name) => page.getByRole('option', { name, exact: true }).click()
    const dialog = page.getByRole('dialog').first()
    const shot = async (name) => {
      if (process.env.CAPTURE) {
        await page.mouse.move(1, 1)
        await page.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
      }
    }
    const save = async (name) => {
      await click(name)
      await expect(dialog).toHaveCount(0)
    }
    const board = page.getByRole('region', { name: 'Onboarding board' })
    const lane = (name) => board.getByRole('region', { name, exact: true })
    const detail = 'Open onboarding for Avery Chen'
    const journey = dialog.getByRole('list', { name: 'Onboarding stages' })
    const stageRows = journey.locator('button.ob-stage-toggle')
    const expanded = journey.locator('button.ob-stage-toggle[aria-expanded="true"]')
    async function checkJourney(index) {
      await expect(stageRows).toHaveCount(stages.length)
      await expect(expanded).toHaveCount(1)
      await expect(expanded).toContainText(stages[index])
      await expect(expanded).toHaveAttribute('aria-current', 'step')
      await expect(expanded).toContainText('Current')
      await expect(journey.locator('li[data-stage="past"]')).toHaveCount(index)
      await expect(journey.locator('li[data-stage="future"]')).toHaveCount(stages.length - index - 1)
    }
    const pickDate = async (label, day) => {
      await click(new RegExp('^' + label))
      const input = page.getByLabel('Type ' + label.toLowerCase(), { exact: true })
      await input.fill(day)
      await input.press('Enter')
      await expect(input).toHaveCount(0)
    }
    await page.goto(base + 'onboarding')
    await click(/^Preboarding checklist/)
    await expect(journey).toHaveCount(0)
    await click('Edit Confirm contract and start date')
    await click(/^Task owner/)
    await option(manager.title)
    await page.getByLabel('Days from start').fill('-3')
    await click('Add task')
    await page.getByLabel('Task name').fill('Send welcome pack')
    await btn('Reorder Send welcome pack').press('ArrowUp')
    await expect(page.getByLabel('Task name')).toHaveValue('Send welcome pack')
    await expect(btn('Edit Send welcome pack')).toHaveAttribute('aria-expanded', 'true')
    await save('Save checklist')
    await click(/^Access setup checklist/)
    await click('Edit GitHub')
    await page.getByLabel('Access level').fill('Repository read')
    await save('Save checklist')
    await click('Hiring pipeline')
    await tab('Pipeline')
    await click(/^Review offer/)
    await click('Offer accepted')
    await save('Hire and add to Team')
    await tab('Candidates')
    await click('Avery Chen')
    await dialog.getByText('View onboarding', { exact: true }).click()
    await checkJourney(0)
    await shot('journey-first-open')
    await stageRows.nth(2).click()
    await expect(expanded).toHaveCount(2)
    await expect(journey.getByText('Introduce the team', { exact: false })).toBeVisible()
    await btn('Reorder Introduce the team').press('ArrowDown')
    const firstDay = journey.getByRole('list', { name: 'First day tasks' })
    await expect(firstDay.getByRole('button').first()).toHaveAccessibleName(
      'Reorder Meet the onboarding buddy',
    )
    const contract = btn('Reorder Confirm contract and start date')
    await contract.dragTo(btn('Reorder Introduce the team'))
    await expect(journey.getByRole('button', { name: /^Reorder / }).first()).toHaveAccessibleName(
      'Reorder Confirm contract and start date',
    )
    await expect(journey.getByRole('checkbox')).toHaveCount(3)
    await click('Expand all stages')
    await expect(expanded).toHaveCount(stages.length)
    await expect(journey.getByText('Probation decision')).toHaveCount(0)
    await expect(journey.getByRole('button', { name: 'Add task' })).toHaveCount(1)
    await click('Collapse all stages')
    await expect(expanded).toHaveCount(0)
    await stageRows.first().press('Enter')
    await checkJourney(0)
    await expect(dialog).toContainText('Send welcome pack')
    await expect(dialog).toContainText('Maya Lee')
    const hired = (await (await page.request.get(endpoint)).json()).data.items.find(
      (r) => r.kind === 'person' && r.title === offer.title,
    )
    assert.equal(hired.onboarding.start, moveDay(today, 14))
    assert.ok(!JSON.stringify(hired).includes('140,000'))
    await pickDate('Start date', 'tomorrow')
    await page.getByRole('checkbox').first().click()
    await expect(expanded).toContainText('1/3')
    await stageRows.first().click()
    await stageRows.first().click()
    await expect(journey.getByRole('checkbox').first()).toBeChecked()
    await shot('onboarding-drawer')
    const preboarding = journey.getByRole('list', { name: 'Preboarding tasks' })
    await contract.dragTo(btn('Reorder Arrange equipment delivery'))
    await expect(preboarding.getByRole('checkbox').last()).toBeChecked()
    await expect(preboarding.getByRole('checkbox').first()).toHaveAccessibleName('Complete Send welcome pack')
    await expect(expanded).toContainText('1/3')
    await shot('task-order')
    const stored = (await (await page.request.get(endpoint)).json()).data.items.find(
      (r) => r.id === hired.id,
    ).onboarding
    assert.equal(stored.start, hired.onboarding.start)
    assert.equal(stored.lists[0][2].title, 'Confirm contract and start date')
    assert.equal(stored.lists[0][2].done, false)
    assert.equal(stored.lists[2][0].title, 'Meet the onboarding buddy')
    await save('Save progress')
    await page.reload()
    await expect(lane('Preboarding')).toContainText('1/3')
    await shot('onboarding-board')
    const state = async () => (await (await page.request.get(endpoint)).json()).data.items
    const employee = (await state()).find((r) => r.kind === 'person' && r.title === offer.title)
    assert.equal(employee.onboarding.lists[0][2].done, true)
    assert.equal(employee.onboarding.lists[0][2].owner, manager.id)
    assert.equal(employee.onboarding.lists[0][2].offset, -3)
    assert.equal(employee.onboarding.lists[1][2].access.level, 'Repository read')
    assert.equal(employee.body, '')
    assert.equal(employee.candidate, undefined)
    await page.setViewportSize({ width: 390, height: 844 })
    await click(detail)
    await checkJourney(0)
    await shot('journey-mobile')
    await click('Edit Send welcome pack')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('onboarding-mobile')
    await page.setViewportSize({ width: 320, height: 760 })
    await click('Expand all stages')
    await expect(expanded).toHaveCount(stages.length)
    assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 390, height: 844 })
    await click('Cancel')
    assert.ok(await board.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1440, height: 960 })
    for (let i = 0; i < 6; i++) {
      await expect(lane(stages[i])).toContainText(offer.title)
      await click(detail)
      await checkJourney(i)
      if (i === 2) {
        await stageRows.first().click()
        await expect(expanded).toHaveCount(2)
        await expect(journey.getByText('Send welcome pack', { exact: false })).toBeVisible()
        await expect(journey.getByRole('checkbox')).toHaveCount(2)
        await contract.press('ArrowUp')
        await expect(preboarding.getByRole('button').nth(1)).toHaveAccessibleName(
          'Reorder Confirm contract and start date',
        )
        await expect(stageRows.first()).toContainText('3/3')
        await shot('journey-history')
        await stageRows.first().click()
      }
      if (i === 5) {
        await shot('journey-probation')
        await page.setViewportSize({ width: 320, height: 760 })
        assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await page.setViewportSize({ width: 1440, height: 960 })
      }
      if (i === 1) {
        await expect(btn('Save progress')).toBeDisabled()
        await expect(dialog.getByText('Manage access')).toHaveCount(0)
        const systems = ['Work email', 'Slack', 'GitHub', 'Issue tracker']
        const level = journey.getByRole('textbox', { name: 'Access level', exact: true })
        const email = btn('Edit access for Work email')
        await expect(journey.locator('.ob-system-icon')).toHaveCount(systems.length)
        await shot('access-setup')
        const grips = journey.getByRole('button', { name: /^Reorder / })
        const grip = btn('Reorder Work email')
        const start = await grip.boundingBox()
        const end = await btn('Reorder GitHub').boundingBox()
        await page.mouse.move(start.x + 12, start.y + 15)
        await page.mouse.down()
        await page.mouse.move(end.x + 12, end.y + 15, { steps: 8 })
        await expect(journey.locator('[data-drop="after"]')).toContainText('GitHub')
        if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/reorder.png' })
        await page.mouse.up()
        await expect(grips.nth(2)).toHaveAccessibleName('Reorder Work email')
        await page.reload()
        await checkJourney(1)
        await expect(grips.nth(2)).toHaveAccessibleName('Reorder Work email')
        await grip.press('ArrowUp')
        await expect(grips.nth(1)).toHaveAccessibleName('Reorder Work email')
        await expect(grip).toBeFocused()
        await grip.press('ArrowUp')
        await expect(grips.first()).toHaveAccessibleName('Reorder Work email')
        await pickDate('Start date', moveDay(today, 4))
        for (const [index, system] of systems.entries()) {
          const name = 'Edit access for ' + system
          await btn(name).press('Enter')
          await click(/^Access owner/)
          await option(manager.title)
          await level.fill(['Mailbox', 'Member', 'Read', 'Member'][index])
          await click(/^Access status/)
          await option(index === 0 ? 'Granted' : index === 3 ? 'Not required' : 'Verified')
          if (index === 0) {
            await expect(btn('Save progress')).toBeDisabled()
            await click('Edit access for Slack')
            await expect(email).toHaveAttribute('aria-expanded', 'false')
            await expect(email).toContainText('Draft')
            await expect(level).toHaveValue('')
            await level.fill('Read only')
            await click('Discard draft')
            await email.click()
            await expect(level).toHaveValue('Mailbox')
            await shot('access-manual')
            await grip.press('ArrowDown')
            await expect(grips.nth(1)).toHaveAccessibleName('Reorder Work email')
            await expect(email).toHaveAttribute('aria-expanded', 'true')
            await expect(level).toHaveValue('Mailbox')
            await grip.press('ArrowUp')
            await expect(grips.first()).toHaveAccessibleName('Reorder Work email')
          }
          if (index === 3) {
            await expect(btn('Save access')).toBeDisabled()
            await journey.getByRole('textbox', { name: 'Reason', exact: true }).fill('Managed in GitHub')
          }
          await click('Save access')
          await expect(btn(name)).toContainText(manager.title)
          await expect(btn(name)).not.toContainText('Draft')
          await expect(page.getByRole('dialog')).toHaveCount(1)
          await checkJourney(1)
        }
        await expect(journey).toContainText('2 verified · 1 pending · 1 not required')
        await expect(btn('Move to First day')).toHaveCount(0)
        await expect(email).toContainText('Granted')
        await email.click()
        await page.setViewportSize({ width: 320, height: 760 })
        assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await page.setViewportSize({ width: 1440, height: 960 })
        await click(/^Access status/)
        await option('Verified')
        await click('Save access')
        await expect(email).toContainText('Verified')
        await expect(expanded).toContainText('4/4')
        await email.click()
        await shot('onboarding-access-drawer')
        await expect(btn('Move to First day')).toBeEnabled()
        await btn('Add system').press('Enter')
        const systemName = journey.getByRole('textbox', { name: 'System name' })
        await expect(systemName).toBeFocused()
        await expect(dialog.getByRole('link', { name: 'Add missing systems in Team' })).toHaveCount(0)
        await expect(btn('Save system')).toBeDisabled()
        await expect(btn('Move to First day')).toBeDisabled()
        await systemName.fill('  SLACK ')
        await expect(dialog).toContainText('This system is already listed.')
        await expect(btn('Save system')).toBeDisabled()
        await systemName.fill('  Linear ')
        await click(/^Access owner/)
        await option(manager.title)
        await level.fill('Member')
        await expect(page.getByRole('dialog')).toHaveCount(1)
        await shot('add-system')
        await page.setViewportSize({ width: 320, height: 760 })
        assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await page.setViewportSize({ width: 1440, height: 960 })
        await click('Save system')
        const linear = btn('Edit access for Linear')
        await expect(linear).toHaveAttribute('aria-expanded', 'true')
        await expect(linear).toBeFocused()
        await expect(linear).toContainText('Pending')
        await expect(expanded).toContainText('4/5')
        await expect(btn('Move to First day')).toHaveCount(0)
        await click(/^Access status/)
        await option('Verified')
        await click('Save access')
        await expect(linear).toContainText('Verified')
        await expect(expanded).toContainText('5/5')
        await systemName.fill(' slack ')
        await expect(btn('Save access')).toBeDisabled()
        await expect(dialog).toContainText('This system is already listed.')
        await systemName.fill('  Linear projects ')
        await level.fill('Viewer')
        await expect(btn(/^Access status/)).toContainText('Pending')
        await shot('edit-system')
        await click('Save access')
        const renamed = btn('Edit access for Linear projects')
        await expect(renamed).toHaveAttribute('aria-expanded', 'true')
        await expect(renamed).toContainText('Viewer')
        await expect(renamed).toContainText('Pending')
        await expect(expanded).toContainText('4/5')
        await click('Remove system')
        await expect(dialog).toContainText('Linear projects from Avery Chen')
        await expect(page.getByRole('dialog')).toHaveCount(1)
        await click('Keep system')
        await expect(systemName).toHaveValue('Linear projects')
        await click('Remove system')
        await shot('remove-system')
        await click('Remove from list')
        await expect(renamed).toHaveCount(0)
        await expect(expanded).toContainText('4/4')
        await checkJourney(1)
        await save('Move to First day')
        await page.reload()
        await expect(lane('First day')).toContainText(offer.title)
        const plan = (await state()).find((p) => p.id === employee.id).onboarding
        assert.equal(plan.stage, 2)
        assert.equal(plan.start, moveDay(today, 4))
        assert.equal(plan.lists[1][0].access.status, 'Verified')
        await page.goto(base + 'team/' + employee.id + '?tab=access')
        const access = page.getByRole('tabpanel', { name: 'Access' })
        await expect(access.locator('.ob-system-icon')).toHaveCount(systems.length)
        await expect(access.locator('[data-tone="positive"]').filter({ hasText: 'Verified' })).toHaveCount(3)
        await expect(access.getByText('Managed in GitHub', { exact: true })).toBeVisible()
        const slack = btn('Edit access for Slack')
        await expect(slack.locator('.ob-system-date')).toBeVisible()
        await expect(slack.locator('.ob-inline-date')).toBeHidden()
        await expect(access.locator('.ob-system-state small')).toHaveCount(0)
        await shot('onboarding-access')
        await page.setViewportSize({ width: 390, height: 844 })
        await expect(access).toBeVisible()
        await expect(slack.locator('.ob-inline-date')).toBeVisible()
        await expect(slack.locator('.ob-system-date')).toBeHidden()
        await shot('onboarding-access-mobile')
        assert.ok(await access.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        await page.setViewportSize({ width: 1440, height: 960 })
        await page.getByText('View onboarding', { exact: true }).click()
        await checkJourney(2)
        await click('Cancel')
        continue
      }
      await expect(dialog.getByRole('checkbox').first()).toBeVisible()
      for (const box of await dialog.getByRole('checkbox').all())
        if (!(await box.isChecked())) await box.click()
      await expect(dialog.getByRole('checkbox', { checked: false })).toHaveCount(0)
      if (i === 5) {
        await tab('Extend')
        await pickDate('Next review date', moveDay(today, 95))
        await save('Extend probation')
        await click(detail)
        await expect(dialog.getByRole('checkbox').first()).toBeVisible()
        for (const box of await dialog.getByRole('checkbox').all()) {
          await expect(box).not.toBeChecked()
          await box.click()
        }
        await tab('Confirm')
        await save('Confirm employment')
      } else await save('Move to ' + stages[i + 1])
    }
    await page.reload()
    await expect(board).not.toContainText(offer.title)
    await tab('Active employees')
    await expect(btn(/^Avery Chen Platform engineer/)).toBeVisible()
    assert.equal((await state()).find((p) => p.id === employee.id).onboarding.stage, 6)
    await click(/^Avery Chen Platform engineer/)
    await tab('Access')
    await click('Edit access for GitHub')
    await page.getByLabel('Access level').fill('Write')
    await expect(btn(/^Access status/)).toContainText('Pending')
    await save('Save access')
    await expect(btn('Edit access for GitHub')).toContainText('Pending')
    await page.goto(base + 'team/' + manager.id + '?tab=access')
    await click('Add system')
    await page.getByLabel('System name').fill('Wiki')
    await save('Save access')
    await expect(btn('Edit access for Wiki').locator('.ob-system-icon')).toBeVisible()
    const updated = (await state()).find((p) => p.id === manager.id)
    assert.equal(updated.onboarding, undefined)
    assert.equal(updated.systemAccess[0].title, 'Wiki')
    await page.goto(base + 'onboarding')
    await click('Start onboarding')
    await checkJourney(0)
    await dialog.getByRole('button', { name: 'Start onboarding', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    const enrolled = (await state()).find((p) => p.id === manager.id)
    assert.equal(enrolled.onboarding.lists[1][0].title, 'Wiki')
    assert.equal(enrolled.systemAccess, undefined)
    await page.goto(base + 'onboarding/' + manager.id)
    await stageRows.nth(1).click()
    await click('Edit access for Wiki')
    await click('Remove system')
    await click('Remove from list')
    await expect(journey).toContainText('0 systems')
    await page.reload()
    await checkJourney(0)
    await stageRows.nth(1).click()
    await expect(journey).toContainText('0 systems')
    await expect(btn('Add system')).toBeEnabled()
    // Personal-mode fixture with the entire provider history and approval route intercepted.
    const linked = examples[0]
    linked.onboarding.lists[1].splice(2, 1)
    const personal = endpoint.replace('/example', '/personal')
    const profile = await page.request.post(personal + '/imports', {
      headers: { 'If-Match': '"0"' },
      data: { items: [manager, linked], descriptions: {} },
    })
    assert.equal(profile.status(), 200, await profile.text())
    const jobs = []
    let version = 0
    await page.route('**/integrations/access/**', async (route) => {
      const req = route.request()
      const headers = { etag: '"2"' }
      assert.ok(req.url().endsWith('/integrations/access/' + linked.id))
      if (req.method() === 'GET') return route.fulfill({ headers, json: { jobs, version } })
      const cmd = req.postDataJSON()
      assert.equal(cmd.action, version ? 'Grant' : 'Check')
      assert.equal(cmd.version, version)
      assert.deepEqual(cmd.grant, {
        system: 'GitHub',
        owner: manager.id,
        level: 'Member',
        binding: { provider: 'GitHub', target: 'sample/platform', account: 'sample-user' },
      })
      jobs.unshift({
        grant: cmd.grant,
        action: cmd.action,
        at: Date.now(),
        message: '',
        result: version ? 'Granted' : 'Absent',
      })
      version += 2
      return route.fulfill({ status: 202, headers, json: { version: version - 1 } })
    })
    await page.goto('http://127.0.0.1:5309/?role=em#/onboarding/' + linked.id)
    await checkJourney(1)
    const github = btn('Edit access for GitHub')
    await click('Add system')
    await page.getByLabel('System name').fill('GitHub')
    await click(/^Access owner/)
    await option(manager.title)
    await click(/^Access integration/)
    await option('GitHub')
    await page.getByLabel('Organization/team slug').fill('sample/platform')
    await page.getByLabel('GitHub username').fill('sample-user')
    await expect(btn('Check membership')).toHaveCount(0)
    await click('Save system')
    await expect(btn('Check membership')).toBeEnabled()
    assert.equal(version, 0)
    await expect(btn('Approve and grant')).toHaveCount(0)
    await click('Check membership')
    const approve = btn('Approve and grant')
    await expect(approve).toBeVisible()
    assert.equal(version, 2)
    await journey.locator('.ob-systems').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await shot('access-grant')
    await page.setViewportSize({ width: 390, height: 844 })
    await approve.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    assert.ok(await journey.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('access-grant-mobile')
    await page.setViewportSize({ width: 1440, height: 960 })
    await approve.click()
    await expect(btn('Cancel')).toBeDisabled()
    await expect(github).toContainText('Granted')
    await expect(approve).toHaveCount(0)
    await expect(expanded).toContainText('1/4')
    await click(/^Access status/)
    await option('Verified')
    await click('Save access')
    await expect(github).toContainText('Verified')
    await expect(expanded).toContainText('2/4')
    await page.reload()
    await checkJourney(1)
    await expect(github).toContainText('Verified')
    assert.equal(version, 4)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.httpServer.close()
  }
})
