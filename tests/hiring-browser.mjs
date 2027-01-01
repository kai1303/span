import { screenCv } from './cv-screen-browser.mjs'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: Number(process.env.HIRING_PREVIEW_PORT ?? 5299),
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
    await page.emulateMedia({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(String(err)))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
    })
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const shot = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
    }
    const url = server.resolvedUrls.local[0] + '?example&role=em#/hiring'
    const tab = async (name, root = page) => {
      const direct = root.getByRole('tab', { name, exact: true })
      if (
        root !== page ||
        !['Overview', 'Insights', 'Open positions', 'Pipeline', 'Candidates', 'Interviews'].includes(name) ||
        (await direct.isVisible())
      )
        return direct.click()
      await page.getByRole('button', { name: /^(More hiring views|Hiring view,)/ }).click()
      await page.getByRole('menuitem', { name, exact: true }).click()
    }
    const fitsPage = async (reader) => {
      const canvas = reader.locator('canvas')
      await expect(canvas).toBeVisible()
      await expect
        .poll(() =>
          canvas.evaluate((el) => {
            const box = el.parentElement
            return (
              el.style.height !== '' &&
              box.scrollWidth <= box.clientWidth + 1 &&
              box.scrollHeight <= box.clientHeight + 1 &&
              (Math.abs(el.clientWidth - box.clientWidth) <= 1 ||
                Math.abs(el.clientHeight - box.clientHeight) <= 1)
            )
          }),
        )
        .toBe(true)
    }
    const dialog = page.getByRole('dialog')
    const fill = (label, text) => dialog.getByLabel(label, { exact: true }).fill(text)
    const select = async (name, value) => {
      await dialog.getByRole('button', { name: new RegExp('^' + name + ',') }).click()
      await page.getByRole('option', { name: value, exact: true }).click()
    }
    const save = async (name = 'Save changes') => {
      await click(name)
      await expect(dialog).toHaveCount(0)
    }
    const seed = await page.request.post('http://127.0.0.1:5188/api/v1/workspaces/example/imports', {
      headers: { 'If-Match': '"0"' },
      data: {
        items: [
          {
            kind: 'meeting',
            id: 'stand',
            title: 'Standup',
            start: new Date().toLocaleDateString('sv-SE'),
            time: '09:00',
            minutes: 15,
            body: '',
            target: '',
            projectId: '',
            team: false,
            status: 'Planned',
            pinned: false,
            updated: 1,
          },
        ],
        descriptions: {},
      },
    })
    assert.equal(seed.status(), 200)
    await page.goto(url)
    await click('Load example pipeline')
    const board = page.getByRole('region', { name: 'Candidate board' })
    await expect(board).toBeVisible()
    await shot('pipeline')
    await page.setViewportSize({ width: 944, height: 854 })
    await tab('Candidates')
    await expect(page.getByRole('tablist', { name: 'Hiring view' }).getByRole('tab')).toHaveText([
      'Pipeline',
      'Candidates',
      'Interviews',
    ])
    await shot('candidate-library')
    await page
      .getByRole('row')
      .filter({ hasText: 'Riley Chen' })
      .getByRole('button', { name: 'Open CV' })
      .click()
    await expect(dialog.locator('canvas')).toBeVisible()
    await expect(dialog).toContainText('1 / 1')
    await fitsPage(dialog)
    await shot('read-only-cv')
    await click('Close')
    await tab('Pipeline')
    await page.setViewportSize({ width: 1366, height: 900 })
    const lane = (name) => board.getByRole('region', { name, exact: true })
    const card = (name) => board.getByRole('group', { name, exact: true })
    await expect(lane('Sourced')).toContainText('Elena Park')
    await expect(lane('CV screening')).toContainText('Taylor Reed')
    await card('Elena Park').dragTo(lane('CV screening'), { targetPosition: { x: 45, y: 48 } })
    await expect(lane('CV screening')).toContainText('Elena Park')
    await page.reload()
    await expect(lane('CV screening')).toContainText('Elena Park')
    await click('Move Elena Park')
    await expect(dialog.getByRole('tablist')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Stage, Screening', exact: true })).toBeVisible()
    await select('Stage', 'Sourced')
    await save('Move candidate')
    await expect(lane('Sourced')).toContainText('Elena Park')
    await click('Elena Park')
    await expect(dialog.getByRole('button', { name: /^CV screening/ })).toBeVisible()
    await click('Cancel')
    await expect(dialog).toHaveCount(0)
    await tab('By round')
    await expect(lane('Technical')).toContainText('Alex Morgan')
    await shot('board-rounds')
    // Check the animated path independently of the reduced-motion workflow below.
    const motionPage = await browser.newPage({
      reducedMotion: 'no-preference',
      viewport: { width: 836, height: 854 },
    })
    motionPage.on('pageerror', (err) => errors.push(String(err)))
    motionPage.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await motionPage.goto(url + '/applicant-riley?view=interviews')
    const drawer = motionPage.getByRole('dialog')
    const technical = drawer.getByRole('button', { name: /^Technical/ })
    const asyncSkill = drawer.getByRole('button', { name: 'Async handling' })
    const scorecard = drawer.getByRole('button', { name: 'Maya Chen scorecard, Yes' })
    const review = drawer.getByRole('button', { name: 'Edit scorecard' })
    await expect(asyncSkill).toHaveCount(0)
    await drawer.getByRole('button', { name: 'Compare scores' }).click()
    await expect(asyncSkill).toBeVisible()
    await technical.press('Enter')
    await expect(asyncSkill).toHaveCount(0)
    await expect(technical).toBeFocused()
    await technical.press('Enter')
    await expect(asyncSkill).toBeVisible()
    await asyncSkill.click()
    await expect(drawer.getByText(/A stale response/)).toHaveCount(0)
    await asyncSkill.click()
    await expect(drawer.getByText(/A stale response/)).toBeVisible()
    await scorecard.click()
    await expect(review).toBeVisible()
    await scorecard.click()
    await expect(review).toHaveCount(0)
    await expect(drawer.getByRole('tablist', { name: 'Candidate details' })).toHaveCount(0)
    const cvToggle = drawer.getByRole('button', { name: /^CV screening/ })
    await cvToggle.press('Enter')
    await expect(drawer.getByRole('region', { name: 'Screening summary' })).toBeVisible()
    await cvToggle.press('Enter')
    await expect(drawer.getByRole('region', { name: 'Screening summary' })).toHaveCount(0)
    await expect(technical).toHaveAttribute('aria-expanded', 'true')
    const toggle = drawer.getByRole('button', { name: 'CV', exact: true })
    await expect(drawer.getByRole('button', { name: 'Edit profile' })).toHaveCount(0)
    await toggle.click()
    await expect(drawer.getByRole('button', { name: 'Edit profile' })).toHaveCount(0)
    await expect(drawer.locator('canvas')).toBeVisible()
    await toggle.press('Enter')
    await expect(drawer.getByRole('button', { name: 'Open CV' })).toBeVisible()
    await expect(toggle).toBeFocused()
    await toggle.press('Space')
    await expect(drawer.locator('canvas')).toBeVisible()
    await motionPage.close()
    const riley = card('Riley Chen')
    await expect(riley).toContainText('Leo Tran')
    await expect(riley).toContainText('3/5 · No')
    await expect(riley).not.toContainText('Schedule')
    await riley.getByRole('button', { name: /Technical.*Leo Tran/ }).click()
    const progress = dialog.getByRole('region', { name: 'Interview summary' })
    await expect(dialog).not.toContainText('rounds reviewed')
    await expect(dialog.getByRole('tablist', { name: 'Candidate details' })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: /^Technical/ })).toHaveAttribute('aria-expanded', 'true')
    const scroll = dialog.locator('.hi-candidate > .hi-form')
    await scroll.evaluate((el) => (el.scrollTop = 0))
    const heading = dialog.locator('.ds-modal-heading')
    await expect(heading).not.toContainText('Technical')
    const profile = dialog.getByRole('button', { name: 'CV', exact: true })
    await expect(profile).toHaveAttribute('aria-expanded', 'false')
    await expect(profile).toHaveText('CV')
    await click('Open CV')
    const exampleCv = page.getByRole('dialog', { name: 'Riley Chen · CV' })
    await expect(exampleCv.locator('canvas')).toBeVisible()
    await exampleCv.getByRole('button', { name: 'Close' }).click()
    await expect(profile).toHaveAttribute('aria-expanded', 'false')
    const timeline = dialog.getByRole('heading', { name: 'Hiring journey' })
    const previewCv = dialog.getByRole('region', { name: 'CV preview' })
    await expect(previewCv).toHaveCount(0)
    const compactTop = (await timeline.boundingBox()).y
    await profile.click()
    await expect(profile).toHaveAttribute('aria-expanded', 'true')
    await expect(previewCv.locator('canvas')).toBeVisible()
    await expect(dialog).toHaveCount(1)
    await expect.poll(async () => (await timeline.boundingBox()).y).toBeGreaterThan(compactTop + 100)
    await expect(dialog.getByLabel('Candidate name')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Open CV' })).toHaveCount(0)
    for (const label of ['Next action', 'Private notes', 'Email', 'Skills']) {
      await expect(dialog.getByLabel(label, { exact: true })).toHaveCount(0)
    }
    await expect(dialog.getByRole('button', { name: /^Follow-up date/ })).toHaveCount(0)
    await expect(dialog).not.toContainText('2 of 2 required skills')
    await expect(dialog).not.toContainText('Inbound · Sourced')
    await expect(timeline).toBeVisible()
    await page.mouse.move(0, 0)
    await page.setViewportSize({ width: 836, height: 854 })
    await fitsPage(previewCv)
    if (process.env.CAPTURE) {
      await expect(page.locator('.tst-title').filter({ hasText: 'Changes saved' })).toBeHidden()
      await dialog.screenshot({ path: process.env.CAPTURE + '/profile-clean.png', animations: 'disabled' })
    }
    await profile.click()
    await expect(previewCv).toHaveCount(0)
    await expect.poll(async () => (await timeline.boundingBox()).y).toBeLessThan(compactTop + 2)
    await page.mouse.move(0, 0)
    if (process.env.CAPTURE) {
      await dialog.screenshot({ path: process.env.CAPTURE + '/profile-compact.png', animations: 'disabled' })
      await page.setViewportSize({ width: 1440, height: 1130 })
      await dialog.screenshot({
        path: process.env.CAPTURE + '/candidate-timeline.png',
        animations: 'disabled',
      })
      await page.setViewportSize({ width: 836, height: 854 })
    }
    const changes = dialog.getByRole('list', { name: 'Hiring stages' }).locator(':scope > li')
    await expect(changes).toHaveCount(7)
    await expect(changes.first()).toContainText('Sourced')
    await expect(changes.nth(1)).toContainText('CV screening')
    await expect(changes.nth(2)).toContainText('Screening interview')
    await expect(changes.nth(3)).toContainText('Technical interview')
    await expect(changes.nth(4)).toContainText('System design')
    await expect(changes.nth(5)).toContainText('Behavioral')
    await expect(changes.last()).toContainText('Offer')
    const expanded = dialog.locator('.hi-step-toggle[aria-expanded=true]')
    await expect(expanded).toHaveCount(1)
    await expect(expanded).toHaveAttribute('aria-current', 'step')
    await expect(expanded).toContainText('Current')
    await expect(progress).toHaveCount(0)
    await expect(changes.nth(1).locator('.hi-step-dot svg')).toHaveCount(0)
    await expect(changes.nth(2).locator('.hi-step-dot svg')).toHaveCount(1)
    const votes = changes.nth(3).locator('.hi-vote .ds-label-pill')
    await expect(votes).toHaveText(['1 Yes', '1 No', 'No', 'Yes'])
    for (const vote of await votes.all()) {
      await expect(vote).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(vote).toHaveCSS('border-style', 'solid')
    }
    await click('Expand all stages')
    await expect(expanded).toHaveCount(7)
    await expect(changes.nth(2)).toContainText('Confirmed the technical interview')
    await click('Collapse all stages')
    await expect(expanded).toHaveCount(0)
    await scroll.evaluate((el) => (el.scrollTop = 0))
    await page.mouse.move(0, 0)
    if (process.env.CAPTURE)
      await dialog.screenshot({ path: process.env.CAPTURE + '/profile-timeline.png', animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 760 })
    await shot('mobile-profile')
    await dialog.getByRole('button', { name: /^Screening interview/ }).click()
    await click('Edit contact note')
    await expect(dialog.getByRole('textbox', { name: 'Contact note' })).toHaveValue(
      /Confirmed the technical interview/,
    )
    assert.ok(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Done editing contact note')
    await dialog.getByRole('button', { name: /^Screening interview/ }).click()
    await expect(dialog.getByRole('button', { name: 'Edit profile' })).toHaveCount(0)
    await profile.click()
    await expect(dialog.getByRole('button', { name: 'Edit profile' })).toHaveCount(0)
    await fitsPage(previewCv)
    assert.ok(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await profile.click()
    await page.setViewportSize({ width: 1366, height: 900 })
    await dialog.getByRole('button', { name: /^Technical/ }).click()
    await expect(progress).toHaveCount(0)
    assert.ok((await dialog.boundingBox()).x > page.viewportSize().width / 2)
    await expect(changes.nth(3)).toContainText('Walked through the search component')
    const comparison = dialog.getByRole('table', { name: 'Interview ratings' })
    await expect(changes.nth(3)).not.toContainText('scorecards received')
    await expect(dialog.getByRole('button', { name: 'Schedule another interview' })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'More actions for Technical' })).toBeVisible()
    await click('Compare scores')
    await expect(comparison.getByRole('meter')).toHaveCount(6)
    await expect(comparison.getByRole('button', { name: 'Async handling' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(comparison).toContainText('Tested slow requests')
    await expect(comparison).toContainText('A stale response replaced newer results.')
    await dialog
      .getByRole('heading', { name: 'Hiring journey' })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.mouse.move(0, 0)
    await page.setViewportSize({ width: 1440, height: 1000 })
    if (process.env.CAPTURE)
      await expect(page.locator('.tst-title').filter({ hasText: 'Changes saved' })).toBeHidden()
    await shot('interview-review')
    if (process.env.CAPTURE)
      await dialog.screenshot({ path: process.env.CAPTURE + '/skills-compare.png', animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 760 })
    const roundList = dialog.getByRole('list', { name: 'Hiring stages' })
    assert.ok(await roundList.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await expect(comparison.getByText('2/5', { exact: true })).toBeVisible()
    await comparison.getByRole('button', { name: 'Testing' }).click()
    await expect(comparison.getByText(/Missed the out-of-order/)).toBeVisible()
    await expect(comparison.getByText(/A stale response/)).toBeHidden()
    await shot('mobile-comparison')
    const lastRound = roundList.getByRole('listitem').last()
    await lastRound.scrollIntoViewIfNeeded()
    await expect(lastRound).toBeInViewport()
    await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeInViewport()
    await page.setViewportSize({ width: 1366, height: 900 })
    await click('Maya Chen scorecard, Yes')
    await click('Edit scorecard')
    await tab('5', dialog.getByRole('tablist', { name: 'Rating for Testing' }))
    await dialog.getByRole('textbox', { name: 'Observation' }).nth(1).fill('Also tested retries.')
    await dialog.getByRole('textbox', { name: 'Strengths' }).fill('Covered slow responses.')
    await dialog.getByRole('textbox', { name: 'Concerns' }).fill('Did not test keyboard navigation.')
    await save('Advance to System design')
    await expect(lane('System design')).toContainText('Riley Chen')
    await click('Riley Chen')
    await dialog.getByRole('button', { name: /^Technical/ }).click()
    await click('Compare scores')
    await expect(comparison.getByRole('button', { name: 'Testing' })).toHaveAttribute('aria-expanded', 'true')
    await expect(comparison.getByText(/Also tested retries/)).toBeVisible()
    await expect(comparison.getByRole('meter', { name: 'Maya Chen · Testing' })).toHaveAttribute(
      'aria-valuetext',
      '5 out of 5',
    )
    await click('Maya Chen scorecard, Yes')
    await expect(dialog).toContainText('Covered slow responses.')
    await expect(dialog).toContainText('Did not test keyboard navigation.')
    await dialog.getByRole('button', { name: /^Behavioral/ }).click()
    await click('Schedule Behavioral')
    await fill('Interviewer', 'Jo Smith')
    await expect(progress).toContainText('Upcoming · 1')
    await click('Remove draft')
    await dialog.getByRole('button', { name: /^Behavioral/ }).click()
    await click('More actions for Technical')
    await page.getByRole('menuitem', { name: 'Schedule another interview' }).click()
    await fill('Interviewer', 'Jo Smith')
    await expect(progress).toContainText('Upcoming · 1')
    await click('Remove draft')
    await click('Cancel')
    await dialog.getByRole('button', { name: /Discard/ }).click()
    await expect(dialog).toHaveCount(0)
    await tab('Closed')
    await expect(lane('Rejected')).toContainText('Max Scott')
    await tab('Insights')
    const flow = page.getByRole('group', { name: 'Candidate flow' })
    await expect(flow).toBeVisible()
    const icons = flow.locator('.ds-process-step > svg')
    await expect(icons).toHaveCount(8)
    assert.equal(
      await icons.evaluateAll((nodes) => new Set(nodes.map((el) => getComputedStyle(el).color)).size),
      1,
    )
    await flow.getByRole('button', { name: /^Referral, / }).click()
    await expect(page.getByRole('table', { name: 'Candidates' }).locator('tbody tr')).toHaveCount(3)
    await click('Clear selection')
    await tab('Pipeline')
    const layers = board.getByRole('button', { name: /^CV screening rules/ })
    await layers.hover()
    await expect(page.getByText('10 rules across 3 positions', { exact: true })).toBeVisible()
    await layers.click()
    await expect(dialog).toHaveAccessibleName('CV screening rules · 6')
    const modes = dialog.getByRole('tablist', { name: 'Screen new CVs' })
    await expect(modes.getByRole('tab')).toHaveText(['Manual', 'Auto AI'])
    await expect(modes.getByRole('tab', { name: 'Manual' })).toHaveAttribute('aria-selected', 'true')
    const bounds = await dialog.boundingBox()
    assert.ok(bounds.x > page.viewportSize().width / 2)
    await dialog.getByRole('button', { name: /Settings position/ }).click()
    await page.getByRole('option', { name: 'Product designer', exact: true }).click()
    await expect(dialog).toHaveAccessibleName('CV screening rules · 2')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: /^Filter by position,/ }).click()
    await page.getByRole('option', { name: 'Platform engineer', exact: true }).click()
    await layers.focus()
    await expect(layers).toHaveAccessibleName('CV screening rules · 6 rules for Platform engineer')
    await layers.press('Enter')
    await expect(page.getByText('Built and maintained a production service.')).toBeVisible()
    await click('Test rules')
    await expect(page.getByText(/4 of 6 terms mentioned/)).toBeVisible()
    await click('SQL · Ask about this')
    await expect(page.getByText(/What experience, if any, do you have with SQL/)).toBeVisible()
    await click('Back to rules')
    await shot('pipeline-config')
    await click('Cancel')
    const rounds = board.getByRole('button', { name: /^Manage interview rounds/ })
    await rounds.hover()
    await expect(page.getByText('4 rounds for Platform engineer', { exact: true })).toBeVisible()
    await rounds.click()
    await expect(dialog).toHaveAccessibleName('Interview rounds · 4')
    assert.ok((await dialog.boundingBox()).x > page.viewportSize().width / 2)
    await expect(dialog.getByRole('listitem')).toHaveCount(4)
    await click('Round 2 · Technical · 45 min')
    await page.setViewportSize({ width: 390, height: 844 })
    await shot('interviews-mobile')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1366, height: 900 })
    await page.getByLabel('Duration (minutes)').fill('60')
    await page.getByLabel('Default interviewer').fill('Dana')
    await page.getByLabel('Interview focus').fill('Trace a production issue')
    await click('Move earlier')
    await click('Round 2 · Screening · 45 min')
    await click('Skip round')
    await expect(dialog).toHaveAccessibleName('Interview rounds · 3')
    await save('Save rounds')
    await expect(rounds).toHaveAccessibleName(/3 rounds for Platform engineer/)
    await tab('By round')
    await expect(board.getByRole('region').first()).toHaveAccessibleName('Technical')
    await page.reload()
    await expect(rounds).toHaveAccessibleName(/3–4 rounds per position/)
    await rounds.press('Enter')
    await expect(dialog).toHaveAccessibleName('Interview rounds · 3')
    await click('Restore Screening')
    await save('Save rounds')
    await expect(rounds).toHaveAccessibleName(/4 rounds per position/)
    await tab('By round')
    await click('Technical settings')
    await expect(dialog.getByRole('button', { name: 'Round 1 · Technical · 60 min' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(dialog.getByLabel('Default interviewer')).toHaveValue('Dana')
    await click('Cancel')
    await tab('Active')
    await click('Alex Morgan')
    await expect(progress).toContainText('Feedback due · 1')
    await expect(dialog.getByRole('button', { name: 'Schedule interview', exact: true })).toHaveCount(0)
    await click('Schedule another interview')
    await expect(dialog.getByRole('button', { name: /^Round,/ })).toHaveCount(0)
    await expect(dialog.getByLabel('Interviewer', { exact: true }).first()).toHaveValue('Dana')
    await expect(dialog.getByLabel('Duration (minutes)').first()).toHaveValue('60')
    await expect(dialog).toContainText('Trace a production issue')
    await click('Cancel')
    await dialog.getByRole('button', { name: /Discard/ }).click()
    await layers.click()
    await click('Kubernetes · Required')
    await expect(page.getByLabel('Rule name')).toHaveValue('Kubernetes')
    await shot('cv-rules')
    await page.setViewportSize({ width: 390, height: 844 })
    await shot('rules-mobile')
    assert.ok(await page.locator('.hire').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.setViewportSize({ width: 1366, height: 900 })
    await click('Add rule')
    await page.getByLabel('Rule name').fill('Docker')
    const rules = dialog.getByRole('list', { name: 'CV rules' })
    await expect(rules.getByRole('listitem')).toHaveCount(7)
    await tab('Preferred')
    await click('Close rule editor')
    await rules.getByRole('button', { name: 'Docker · Preferred' }).press('Enter')
    await expect(page.getByLabel('Rule name')).toHaveValue('Docker')
    await save('Save rules')
    await expect(layers).toHaveAccessibleName(/11 rules across 3 positions/)
    await layers.click()
    await click('Docker · Preferred')
    await click('Remove rule')
    await save('Save rules')
    await expect(layers).toHaveAccessibleName(/10 rules across 3 positions/)
    await click('Taylor Reed')
    await expect(dialog.getByRole('button', { name: /^CV screening/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(dialog.getByRole('button', { name: 'Advance to interview' })).toHaveCount(0)
    await click('Review again')
    await click('Use sample CV')
    await click('Check CV locally')
    const summary = dialog.getByRole('region', { name: 'Screening summary' })
    await expect(dialog).toContainText('First round · Technical')
    await expect(summary.getByRole('heading', { name: 'CV summary' })).toBeVisible()
    await expect(summary.locator('dd')).toHaveText(['Go, Kubernetes, TypeScript, React', 'SQL, Terraform'])
    const evidence = dialog.getByRole('list', { name: 'CV evidence' })
    await expect(evidence.getByRole('button', { name: /review, Pending$/ })).toHaveCount(6)
    await expect(evidence.locator('blockquote')).toHaveCount(0)
    await click('Go review, Pending')
    await page.getByRole('menuitem', { name: 'Yes', exact: true }).click()
    await click('Kubernetes Required')
    await expect(evidence.locator('blockquote')).toContainText('Migrated twelve workloads')
    await click('Kubernetes review, Pending')
    await page.getByRole('menuitem', { name: 'No', exact: true }).click()
    await fill('Reviewer note for Kubernetes', 'Ask about ownership.')
    await expect(summary.locator('dd')).toHaveText([
      'Go',
      'TypeScript, React',
      'SQL, Terraform',
      'Kubernetes',
    ])
    const stageReview = dialog.getByRole('button', { name: /^CV screening/ })
    await expect(stageReview).toContainText('2 of 6 reviewed')
    const pills = evidence.locator('.ds-label-pill')
    await expect(pills).toHaveText(['Yes', 'No', 'Pending', 'Pending', 'Pending', 'Pending'])
    for (const pill of await pills.all()) await expect(pill).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await click('Kubernetes Required')
    await shot('screen-rules')
    await click('Kubernetes Required')
    await expect(dialog.getByLabel('Reviewer note for Kubernetes')).toHaveValue('Ask about ownership.')
    await click('Reject')
    await expect(page.getByRole('dialog')).toHaveCount(1)
    const rejectPanel = dialog.getByRole('region', { name: 'Reject candidate' })
    const rejectCv = rejectPanel.getByRole('button', { name: 'Confirm rejection' })
    await rejectPanel.getByLabel('Decision reason').fill('  ')
    await expect(rejectCv).toBeDisabled()
    await rejectPanel.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog.getByLabel('Reviewer note for Kubernetes')).toHaveValue('Ask about ownership.')
    await click('Reject')
    await rejectPanel.getByLabel('Decision reason').fill('Production experience could not be verified.')
    await rejectCv.click()
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await tab('Closed')
    await expect(lane('Rejected')).toContainText('Taylor Reed')
    await expect(lane('Rejected')).toContainText('Production experience could not be verified.')
    await click('Taylor Reed')
    await dialog.getByRole('button', { name: /^CV screening/ }).click()
    await expect(stageReview).toContainText('2 of 6 reviewed')
    await expect(evidence.getByRole('button', { name: 'Kubernetes review, No' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Reject', exact: true })).toHaveCount(0)
    await click('Cancel')
    await tab('Overview')
    await shot('overview')
    await page.getByRole('button', { name: /Offers/ }).click()
    await expect(page.getByRole('table', { name: 'Candidates' }).locator('tbody tr')).toHaveCount(1)
    await tab('Interviews')
    await page
      .getByRole('row')
      .filter({ hasText: 'Alex Morgan' })
      .getByRole('button', { name: 'Feedback due' })
      .click()
    await click('Add scorecard')
    await tab('4', dialog)
    await dialog.getByRole('button', { name: 'Recommendation', exact: true }).click()
    await page.getByRole('option', { name: 'Yes', exact: true }).click()
    await fill('Interview feedback', 'Concrete trade-offs and observability plan.')
    await click('Add criterion')
    await fill('Criterion', 'Observability')
    await tab('4', dialog.getByRole('tablist', { name: 'Rating for Observability' }))
    await fill('Observation', 'Proposed latency metrics.')
    await shot('scorecard')
    await save()
    await expect(page.getByText('4/5 · Yes')).toHaveCount(2)
    await click('New position')
    await fill('Position title', 'Senior data engineer')
    await fill('Required skills', 'SQL, Python')
    await save('Create position')
    await expect(page.getByRole('button', { name: 'More hiring views, Open positions' })).toBeVisible()
    await page
      .getByRole('row')
      .filter({ hasText: 'Senior data engineer' })
      .getByRole('button', { name: 'Source' })
      .click()
    await fill('GitHub user search', 'language:Go location:Vietnam')
    await expect(dialog.getByText('Search GitHub')).toHaveAttribute(
      'href',
      /q=language%3AGo\+location%3AVietnam/,
    )
    await expect(dialog.getByText('Search LinkedIn')).toHaveAttribute(
      'href',
      /keywords=Senior\+data\+engineer/,
    )
    await dialog.getByRole('button', { name: 'Add candidate' }).click()
    const sourceText = 'Lou Example\nlou@example.org\nSQL, Rust\nhttps://github.com/lou-example'
    const intakeCalls = []
    const answer = async (route) => {
      intakeCalls.push(route.request().postDataJSON())
      const text = JSON.stringify({
        name: 'Lou Example',
        email: 'lou@example.org',
        skills: ['SQL', 'Rust'],
        github: 'https://github.com/lou-example',
        linkedin: '',
      })
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: JSON.stringify({ text }) + '\n{"done":true}\n',
      })
    }
    await page.route('**/answers', answer)
    await fill('Email', 'existing@example.org')
    await expect(dialog.getByRole('button', { name: 'Fill from CV' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await dialog.getByLabel('Choose profile CV file').setInputFiles({
      name: 'cv.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(sourceText),
    })
    await expect(dialog.getByLabel('CV for profile')).toHaveValue(sourceText)
    assert.equal(intakeCalls.length, 0)
    await shot('profile-intake')
    await click('Send to Codex')
    await expect(dialog.getByLabel('Candidate name')).toHaveValue('Lou Example')
    await expect(dialog.getByLabel('Skills', { exact: true })).toHaveValue('SQL, Rust')
    await expect(dialog.getByLabel('Email', { exact: true })).toHaveValue('existing@example.org')
    await expect(dialog.getByLabel('GitHub URL')).toHaveValue('https://github.com/lou-example')
    assert.deepEqual(
      intakeCalls.map((request) => request.context),
      [{ cv: sourceText }],
    )
    await page.unroute('**/answers', answer)
    await expect(dialog).toContainText('1 of 2 required skills')
    await expect(dialog.getByRole('button', { name: /^Source,/ })).toHaveCount(0)
    await click('Save candidate')
    await expect(dialog.getByLabel('CV URL (required)')).toBeFocused()
    await fill('CV URL (required)', 'http://example.org/resume')
    await click('Save candidate')
    await expect(dialog).toContainText('Use HTTPS links')
    await fill('CV URL (required)', 'https://example.org/resume')
    await fill('Private notes', 'Private sample.')
    await expect(dialog.getByRole('tablist', { name: 'Candidate details' })).toHaveCount(0)
    await click('Add contact note')
    await fill('Contact note', 'Shared role details')
    await fill('Next action', 'Arrange call')
    await save('Save candidate')
    await tab('Candidates')
    await shot('candidates')
    await page.getByLabel('Search candidates').fill('Lou Example')
    const lou = page.getByRole('row').filter({ hasText: 'Lou Example' })
    await expect(lou.getByRole('link', { name: 'Open CV' })).toHaveAttribute(
      'href',
      'https://example.org/resume',
    )
    await click('Lou Example')
    await expect(dialog.getByRole('heading', { name: 'Hiring journey' })).toBeVisible()
    await expect(changes.first()).toContainText('Shared role details')
    await expect(changes.first()).toContainText('Sourced')
    await click('Edit contact note')
    await expect(dialog.getByRole('textbox', { name: 'Contact note' })).toHaveValue('Shared role details')
    await fill('Contact note', 'Shared the role and salary range.')
    await click('Done editing contact note')
    await click('Add contact note')
    await fill('Contact note', 'Temporary draft')
    await click('Remove contact note')
    await expect(changes.filter({ hasText: 'Contact note' })).toHaveCount(1)
    await expect(changes.first()).toContainText('Shared the role and salary range.')
    await save()
    await expect(dialog).toHaveCount(0)
    await click('Lou Example')
    await expect(profile).toHaveAttribute('aria-expanded', 'false')
    await expect(dialog.getByRole('link', { name: 'Open CV' })).toHaveAttribute(
      'href',
      'https://example.org/resume',
    )
    await profile.click()
    await expect(dialog.getByLabel('Next action')).toHaveCount(0)
    await expect(dialog.getByRole('link', { name: 'Open CV' })).toHaveAttribute(
      'href',
      'https://example.org/resume',
    )
    await expect(dialog.getByRole('button', { name: 'Edit profile' })).toHaveCount(0)
    await click('Cancel')
    await lou.getByRole('button', { name: 'Arrange call' }).click()
    await expect(dialog.getByLabel('Next action')).toHaveValue('Arrange call')
    await expect(dialog.getByLabel('Private notes')).toHaveValue('Private sample.')
    await expect(dialog.getByLabel('Email')).toHaveCount(0)
    await dialog.getByLabel('Private notes').fill('Follow up tomorrow')
    await profile.click()
    await profile.click()
    await expect(dialog.getByLabel('Private notes')).toHaveValue('Follow up tomorrow')
    await save()
    await lou.getByRole('button', { name: 'Arrange call' }).click()
    await expect(dialog.getByLabel('Private notes')).toHaveValue('Follow up tomorrow')
    await expect(changes.first()).toContainText('Shared the role and salary range.')
    await click('Cancel')
    await expect(dialog).toHaveCount(0)
    await screenCv({ page, dialog, tab, click, save, shot })
    await click('Lou Example')
    await click('Schedule Screening')
    await expect(dialog.getByRole('button', { name: /^Round,/ })).toHaveCount(0)
    await fill('Interviewer', 'Maya Chen')
    await save()
    await tab('Pipeline')
    await click('Move Lou Example')
    await select('Stage', 'Withdrawn')
    await expect(dialog.getByRole('button', { name: 'Confirm decision' })).toBeDisabled()
    await click('Review interviews')
    await expect(dialog.getByRole('button', { name: /^Screening/ })).toContainText('Maya Chen')
    await click('Cancel interview')
    await save()
    await click('Move Lou Example')
    await select('Stage', 'Offer')
    await save('Move candidate')
    await expect(lane('Offer')).toContainText('Lou Example')
    await click('Lou Example')
    await expect(expanded).toHaveCount(1)
    await expect(expanded).toContainText('Offer')
    await expect(expanded).toContainText('Draft')
    await click('Add offer details')
    await fill('Compensation', 'USD 145,000 per year')
    for (const [label, value] of [
      ['Proposed start date', 'tomorrow'],
      ['Response deadline', 'today'],
    ]) {
      await dialog.getByRole('button', { name: new RegExp('^' + label) }).click()
      const input = page.getByLabel('Type ' + label.toLowerCase(), { exact: true })
      await input.fill(value)
      await input.press('Enter')
      await expect(input).toHaveCount(0)
    }
    await shot('offer-editor')
    await save()
    await lane('Offer')
      .getByRole('button', { name: /Review offer/ })
      .filter({ hasText: 'Draft' })
      .click()
    await click('Mark as sent')
    await click('Add response')
    await fill('Candidate response', 'Asked for a higher base salary.')
    await click('Done')
    await click('Edit offer')
    await fill('Compensation', 'USD 150,000 per year')
    await click('Done')
    await expect(dialog.getByRole('button', { name: 'Offer accepted' })).toHaveCount(0)
    await click('Mark as sent')
    await save()
    await click('Lou Example')
    await expect(expanded).toContainText('Sent')
    const history = dialog.getByRole('region', { name: 'Negotiation history' })
    await expect(history).toContainText('Asked for a higher base salary.')
    await expect(history).toContainText('USD 145,000 per year')
    await expect(history).toContainText('USD 150,000 per year')
    await history.scrollIntoViewIfNeeded()
    await shot('offer-journey')
    await click('Offer declined')
    await expect(page.getByRole('button', { name: 'Confirm decline' })).toBeDisabled()
    await page
      .getByRole('dialog', { name: 'Record declined offer?' })
      .getByRole('button', { name: 'Cancel' })
      .click()
    await click('Offer accepted')
    await expect(page.getByRole('button', { name: 'Hire and add to Team' })).toBeEnabled()
    await click('Hire and add to Team')
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await tab('Insights')
    await expect(flow.getByRole('button', { name: 'Hired, 1', exact: true })).toBeVisible()
    await shot('full-hiring')
    await expect(page.getByText('50%', { exact: true })).toBeVisible()
    await shot('insights')
    await tab('Candidates')
    await click('Lou Example')
    await changes.last().getByText('View Team profile').click()
    await expect(page).toHaveURL(/#\/team\//)
    await expect(page.locator('main')).toContainText('Senior data engineer')
    const data = await (await page.request.get('http://127.0.0.1:5188/api/v1/workspaces/example')).json()
    const team = data.data.items.filter((r) => r.title === 'Lou Example' && r.kind === 'person')
    assert.equal(team.length, 1)
    assert.equal(team[0].body, '')
    assert.equal(team[0].candidate, undefined)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url)
    for (const name of ['Overview', 'Pipeline', 'Open positions', 'Candidates', 'Interviews', 'Insights']) {
      await tab(name)
      await shot('mobile-' + name)
      assert.ok(await page.locator('.hire').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), name)
    }
    await tab('Pipeline')
    await click('Move Elena Park')
    await select('Stage', 'Withdrawn')
    await expect(dialog.getByRole('button', { name: 'Confirm decision' })).toBeDisabled()
    await fill('Decision reason', 'Unavailable')
    await shot('mobile-decision')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await save('Confirm decision')
    await tab('Closed')
    await expect(lane('Withdrawn')).toContainText('Elena Park')
    await click('Elena Park')
    await expect(dialog).toContainText('Unavailable')
    await click('Cancel')
    await expect(dialog).toHaveCount(0)
    await tab('Active')
    await click('Riley Chen')
    await expect(dialog).not.toContainText('rounds reviewed')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Reject')
    const prompt = page.getByRole('dialog', { name: 'Reject candidate?' })
    const confirm = prompt.getByRole('button', { name: 'Confirm rejection' })
    await expect(confirm).toBeDisabled()
    await prompt.getByLabel('Decision reason').fill('Missing keyboard accessibility experience.')
    await confirm.click()
    await expect(dialog).toHaveCount(0)
    await tab('Closed')
    await expect(lane('Rejected')).toContainText('Missing keyboard accessibility experience.')
    await page.goto(url.replace('?example&', '?'))
    await expect(page.getByText('Start your hiring pipeline')).toBeVisible()
    await expect(page.getByText('Load example pipeline')).toHaveCount(0)
    await page.setViewportSize({ width: 944, height: 854 })
    await click('Add candidate')
    const sourceDoc = await browser.newPage()
    await sourceDoc.setContent(
      '<h1>Jamie Lin</h1><p>Backend engineer</p><h2 style="break-before:page">Distributed systems</h2>',
    )
    const buffer = await sourceDoc.pdf({ format: 'A4' })
    await sourceDoc.close()
    const attach = dialog.getByLabel('Choose profile CV file')
    await attach.setInputFiles({
      name: 'bad.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not pdf'),
    })
    await expect(dialog.getByText('Choose a valid PDF file.')).toBeVisible()
    await attach.setInputFiles({ name: 'jamie.pdf', mimeType: 'application/pdf', buffer })
    await expect(dialog.getByLabel('CV for profile')).toHaveValue(/Distributed systems/)
    await expect(dialog.getByLabel(/CV URL/)).toHaveCount(0)
    await fill('Candidate name', 'Jamie Lin')
    await save('Save candidate')
    await tab('Candidates')
    await page.reload()
    const attachedCv = page
      .getByRole('row')
      .filter({ hasText: 'Jamie Lin' })
      .getByRole('button', { name: 'Open CV' })
    await attachedCv.click()
    await expect(dialog).toContainText('1 / 2')
    await click('Next page')
    await expect(dialog).toContainText('2 / 2')
    await click('Zoom in')
    await expect(dialog.getByRole('button', { name: 'Fit page' })).toContainText('125%')
    await click('Previous page')
    await click('Fit page')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(dialog.locator('canvas')).toBeVisible()
    await expect
      .poll(() =>
        dialog.locator('canvas').evaluate(
          (c) =>
            c.width > 0 &&
            c.clientWidth <= window.innerWidth &&
            c
              .getContext('2d')
              .getImageData(0, 0, c.width, c.height)
              .data.some((v, i, d) => i % 4 === 0 && v < 128 && d[i + 3] === 255),
        ),
      )
      .toBe(true)
    await shot('mobile-pdf')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await click('Jamie Lin')
    await profile.click()
    await expect(previewCv).toContainText('1 / 2')
    await expect(dialog.getByRole('button', { name: 'Open CV' })).toHaveCount(0)
    await fitsPage(previewCv)
    await previewCv.getByRole('button', { name: 'Next page' }).click()
    await expect(previewCv).toContainText('2 / 2')
    await previewCv.getByRole('button', { name: 'Zoom in' }).click()
    await expect(previewCv).toContainText('125%')
    await expect(previewCv.locator('canvas')).toBeVisible()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await previewCv.getByRole('button', { name: 'Fit page' }).click()
    await fitsPage(previewCv)
    await shot('mobile-profile-cv')
    await profile.click()
    await expect(previewCv).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Open CV' })).toBeVisible()
    await click('Cancel')
    await expect(dialog).toHaveCount(0)
    await page.goto(url + '/applicant-kai')
    await expect(expanded).toContainText('Sent')
    await expect(history).toContainText('Asked to start one week later.')
    await dialog.getByRole('button', { name: 'Offer declined' }).scrollIntoViewIfNeeded()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('offer-mobile')
    await click('Offer declined')
    await page
      .getByRole('dialog', { name: 'Record declined offer?' })
      .getByLabel('Decision reason')
      .fill('Start date did not work.')
    await click('Confirm decline')
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await tab('Candidates')
    await page.goto(url + '/applicant-kai')
    await expect(expanded).toContainText('Offer declined')
    await dialog.getByRole('button', { name: /^Offer .*Declined$/ }).click()
    await expect(history).toContainText('Start date did not work.')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    server.httpServer.close()
  }
})
