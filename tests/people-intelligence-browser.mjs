import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5299,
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
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (err) => errors.push(String(err)))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
    })
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const shot = async (name) => {
      if (process.env.CAPTURE)
        await page.screenshot({ path: process.env.CAPTURE + '/' + name + '.png', animations: 'disabled' })
    }
    const root = 'http://127.0.0.1:5299/?example&role='
    const tabButton = (name) => page.getByRole('tab', { name, exact: true })
    const tab = (name) => tabButton(name).click()
    const noOverflow = async () =>
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll('main,.pi-view,.pi-card,.pi-prep,.em-content,.ds-modal')]
            .filter((el) => el.scrollWidth > el.clientWidth + 2)
            .map((el) => el.className),
        ),
      ).toEqual([])
    const member = root + 'em#/team/maya?tab=insights'
    const team = root + 'em#/team'
    const flow = page.getByRole('group', { name: 'Contribution flow', exact: true })
    const switchStage = () =>
      tabButton('Category').evaluate(async (button) => {
        const grid = button.closest('.ds-flow').querySelector('.ds-flow-grid')
        button.click()
        await new Promise(requestAnimationFrame)
        return Number(getComputedStyle(grid).opacity)
      })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(team)
    const people = page.getByRole('group', { name: 'People', exact: true })
    await expect(people.getByRole('link')).toHaveText(['Overview', 'Lifecycle'])
    const selected = people.locator('[aria-current="page"]')
    const sectionTabs = page
      .locator('.em-content')
      .getByRole('tablist', { name: /^People (Overview|Lifecycle)$/ })
    const singleRow = async () => {
      await expect(page.locator('main > header').getByRole('tablist')).toHaveCount(0)
      assert.equal(
        await sectionTabs.evaluate((el) => new Set([...el.children].map((t) => t.offsetTop)).size),
        1,
      )
    }
    const followUps = page.getByRole('link', { name: /hiring follow-up/ })
    await expect(followUps).toBeVisible()
    await expect(page.getByText('Alex Morgan', { exact: true })).toHaveCount(0)
    await expect(selected).toHaveText('Overview')
    await singleRow()
    await page.evaluate(() => document.fonts.ready)
    await shot('people-overview')
    await followUps.click()
    await expect(page).toHaveURL(/#\/hiring\?view=overview$/)
    await expect(selected).toHaveText('Lifecycle')
    await expect(tabButton('Hiring 9')).toHaveAttribute('aria-selected', 'true')
    await singleRow()
    await tabButton('Hiring 9').press('ArrowRight')
    await expect(tabButton('Onboarding 0')).toBeFocused()
    await expect(page.getByText('No onboarding in progress')).toBeVisible()
    await click('Edit position checklists')
    await page.getByRole('menuitem', { name: 'Access setup' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await tab('Offboarding 0')
    await expect(page.getByText('No offboarding in progress')).toBeVisible()
    await expect(selected).toHaveText('Lifecycle')
    await page.setViewportSize({ width: 375, height: 812 })
    await noOverflow()
    await shot('people-lifecycle-mobile')
    await page.setViewportSize({ width: 1366, height: 900 })
    await people.getByRole('link', { name: 'Overview' }).click()
    await tab('Responsibilities')
    await expect(selected).toHaveText('Overview')
    await expect(page.getByRole('button', { name: 'New responsibility' })).toBeVisible()
    await page.goBack()
    await expect(tabButton('Directory')).toHaveAttribute('aria-selected', 'true')

    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.setViewportSize({ width: 912, height: 854 })
    await page.goto(team)
    await tab('Insights')
    await expect(flow).toBeVisible()
    assert.ok((await switchStage()) < 1)
    await tabButton('Category').press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    await expect(tabButton('Category')).toBeFocused()
    await expect(flow.getByRole('group', { name: 'Project to Category' })).toBeVisible()
    await expect(flow.locator('.ds-flow-grid')).toHaveCSS('opacity', '1')
    await tabButton('Flow').press('ArrowRight')
    await expect(tabButton('By project')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(tabButton('Flow')).toBeFocused()
    await expect(flow.getByRole('group', { name: 'Engineer to Project' })).toBeVisible()
    await noOverflow()

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1366, height: 900 })
    await page.reload()
    await expect(tabButton('Insights')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('group', { name: 'Contribution flow', exact: true })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await shot('team')
    await tab('By project')
    await page.getByRole('button', { name: /Search relevance Maya Chen/ }).click()
    await expect(page.getByText('Test spelling corrections').first()).toBeVisible()
    await shot('projects')
    await tab('Flow')
    const plot = page.getByRole('region', { name: 'Authorship and reviews' })
    await plot.scrollIntoViewIfNeeded()
    await shot('plot')
    await plot.getByRole('button', { name: /^Maya Chen, Merged/ }).press('Enter')
    await expect(plot).toContainText('Retry payment callbacks')
    await plot.getByRole('button', { name: 'Close evidence' }).click()
    await noOverflow()
    await page
      .getByRole('group', { name: 'Contribution flow', exact: true })
      .getByRole('button', { name: /^Maya Chen,/ })
      .first()
      .click()
    await expect(page.getByText('Retire duplicate pager alerts').first()).toBeVisible()
    await page.getByRole('button', { name: /Leo Tran → Maya Chen/ }).click()
    await expect(page.getByText('Add queue saturation alerts')).toBeVisible()
    await page.getByRole('button', { name: /example\/platform · Maya Chen/ }).click()
    await expect(page.getByRole('region', { name: 'Supporting records' })).toContainText(
      'Tune database failover',
    )
    await shot('heat')
    await page.goto(member)
    await expect(page.getByText('Prepare with evidence')).toBeVisible()
    await shot('member')
    await tab('PRs reviewed')
    const trend = page.getByRole('region', { name: 'Activity trend' })
    await expect(trend).toContainText('3 PRs reviewed')
    await trend.getByRole('button', { name: 'View all 3' }).click()
    await expect(trend).toContainText('Retry payment callbacks')
    await trend.getByRole('button', { name: 'Close evidence' }).click()
    await tab('Tasks completed')
    await trend.locator('.recharts-bar-rectangle path').filter({ visible: true }).last().click()
    await expect(trend.getByRole('region', { name: 'Supporting records' })).toBeVisible()
    await trend.getByRole('button', { name: 'Close evidence' }).click()
    await click('PRs reviewed, current')
    await expect(page.getByText('Retry payment callbacks')).toBeVisible()
    await click('Close evidence')
    await click('Performance review')
    const modal = page.getByRole('dialog')
    await shot('prep')
    await expect(modal.getByRole('button', { name: 'Draft with AI' })).toBeDisabled()
    let calls = 0
    await page.route('**/example/answers', async (route) => {
      const { question, context, agent, ...rest } = route.request().postDataJSON()
      assert.deepEqual(rest, {})
      assert.equal(agent, 'codex')
      assert.match(question, /review notes/)
      assert.equal(context.sources.length, 1)
      assert.deepEqual(Object.keys(context.sources[0]).sort(), ['day', 'fact', 'index', 'title'])
      assert.equal(context.sources[0].title, 'Retire duplicate pager alerts')
      const text = JSON.stringify([{ index: ++calls === 1 ? 2 : 1, text: 'Retired duplicate pager alerts.' }])
      await route.fulfill({
        contentType: 'application/x-ndjson',
        body: JSON.stringify({ text }) + '\n{"done":true}\n',
      })
    })
    await modal.getByRole('checkbox', { name: /Retire duplicate pager alerts/ }).check()
    await click('Draft with AI')
    await expect(modal.getByRole('alert')).toBeVisible()
    await click('Draft with AI')
    await click('Open review draft')
    await expect(modal.getByRole('textbox', { name: 'Supporting evidence' })).toHaveValue(
      /Retire duplicate pager alerts/,
    )
    await shot('review')
    await expect(modal.getByRole('textbox', { name: 'Promotion readiness' })).toHaveValue('')
    await click('Create performance review')
    await expect(modal).toHaveCount(0)
    await page.goto(root + 'em#/team/maya?tab=reviews')
    await page.reload()
    await expect(page.getByText('Retired duplicate pager alerts.')).toBeVisible()
    await page.goto(member)
    await click('Prepare 1:1')
    await click('Suggest topics')
    await expect(modal.getByRole('checkbox', { name: /Lead a production readiness review/ })).toBeChecked()
    await click('Clear selection')
    await modal.getByRole('checkbox', { name: /Lead a production readiness review/ }).check()
    await click('Local outline')
    await modal.getByRole('textbox').fill('What support would help with readiness?')
    if (await modal.getByRole('button', { name: 'Add to next 1:1' }).count()) {
      await click('Add to next 1:1')
    } else {
      await click('Schedule 1:1')
      await modal.getByRole('button', { name: /Create/ }).click()
    }
    await expect(modal).toHaveCount(0)
    await page.goto(root + 'em#/team/maya?tab=one-on-ones')
    await page.reload()
    await expect(page.getByText('What support would help with readiness?', { exact: true })).toBeVisible()
    await page.goto(member)
    await page.getByRole('button', { name: /GitHub account,/ }).click()
    await page.getByText('Unlinked', { exact: true }).click()
    await expect(page.getByRole('button', { name: /GitHub account, Unlinked/ })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: /GitHub account, Unlinked/ })).toBeVisible()
    await page.getByRole('button', { name: /GitHub account,/ }).click()
    await page.getByText('@maya-example', { exact: true }).click()
    await expect(page.getByRole('button', { name: /GitHub account, @maya-example/ })).toBeVisible()
    await page.goto(root + 'em#/team/leo?tab=insights')
    await click('Prepare 1:1')
    await modal.getByRole('checkbox', { name: /Verify capture logs/ }).check()
    await click('Local outline')
    await modal.getByRole('textbox').fill('Discuss capture logs')
    await click('Schedule 1:1')
    await modal.getByRole('button', { name: /Create/ }).click()
    await expect(modal).toHaveCount(0)
    await page.goto(root + 'em#/team/leo?tab=one-on-ones')
    await page.reload()
    await expect(page.getByText('Discuss capture logs', { exact: true })).toBeVisible()
    await page.goto(member)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.reload()
    await expect(page.getByText('Prepare with evidence')).toBeVisible()
    await noOverflow()
    await shot('mobile-member')
    await click('Growth goal')
    await modal.getByRole('checkbox', { name: /Retire duplicate pager alerts/ }).check()
    await click('Local outline')
    await shot('mobile-preparation')
    await noOverflow()
    await click('Open growth goal draft')
    await expect(modal.getByRole('textbox', { name: 'Milestones' })).toHaveValue(/duplicate pager alerts/)
    await modal.getByRole('button', { name: /Create growth goal/ }).click()
    await expect(modal).toHaveCount(0)
    await page.goto(member)
    await page.reload()
    await click('Recognition')
    await modal.getByRole('checkbox', { name: /Add queue saturation alerts/ }).check()
    await click('Local outline')
    await click('Open recognition draft')
    await modal.getByRole('button', { name: /Create recognition/i }).click()
    await expect(modal).toHaveCount(0)
    await page.goto(team)
    await page.reload()
    await tab('Insights')
    await plot.scrollIntoViewIfNeeded()
    await shot('plot-mobile')
    assert.equal(await switchStage(), 1)
    await expect(
      page
        .getByRole('group', { name: 'Contribution flow', exact: true })
        .getByText('Project', { exact: true })
        .last(),
    ).toBeVisible()
    await tab('Outcome')
    await expect(
      page.getByRole('group', { name: 'Contribution flow', exact: true }).getByText('On time'),
    ).toBeVisible()
    await noOverflow()
    await shot('mobile-flow')
    await page.getByRole('region', { name: 'Knowledge heatmap' }).scrollIntoViewIfNeeded()
    await shot('mobile-heat')
    await noOverflow()
    await page.setViewportSize({ width: 1200, height: 820 })
    await page.goto('http://127.0.0.1:5299/components.html#flow-preview')
    await tab('4 stages')
    await expect(page.locator('#flow-preview').getByText('Engineer', { exact: true })).toBeVisible()
    await tab('3 stages')
    await expect(page.locator('#flow-preview').getByText('Engineer', { exact: true })).toHaveCount(0)
    await page.goto('http://127.0.0.1:5299/components.html#bubble-preview')
    await click('Show initials')
    const dot = page.getByRole('button', { name: /^Index, Days/ })
    await dot.press('Enter')
    await expect(dot).toHaveAttribute('aria-pressed', 'true')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await server.close()
  }
})
