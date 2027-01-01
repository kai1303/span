import { expect } from '@playwright/test'
import { demo, expectPriorityColors } from './gallery-browser.mjs'
demo('ActivityFeed', 'send a sample comment and verify the composer clears', async ({ b, input, s }) => {
  await input('Comment').fill('Ready for release')
  await b('Send comment').click()
  await expect(s).toContainText('Ready for release')
  await expect(input('Comment')).toHaveValue('')
  await expect(b('Send comment')).toBeDisabled()
})
demo('DependencyRow', 'inspect an upstream dependency with the keyboard', async ({ b, s }) => {
  await b('Blocked by Processor approval').press('Enter')
  await expect(s).toContainText('Waiting for the payment provider')
})
demo('DetailsPane', 'switch dependencies then close and return focus', async ({ role, b }) => {
  await b('Blocked by Processor approval').click()
  await expect(role('complementary', 'Processor approval details')).toBeVisible()
  await b('Blocks Mobile checkout').click()
  await expect(role('complementary', 'Mobile checkout details')).toBeVisible()
  await b('Close details').click()
  await expect(role('complementary')).toHaveCount(0)
  await expect(b('Blocks Mobile checkout')).toBeFocused()
})
demo('ConfirmDialog', 'cancel a reset then confirm it', async ({ b, input, d, s }) => {
  await input('Comment').fill('Reset check')
  await b('Send comment').click()
  await b('Reset activity').click()
  await b('Cancel', d).click()
  await expect(s).toContainText('Reset check')
  await b('Reset activity').click()
  await b('Reset activity', d).click()
  await expect(s).not.toContainText('Reset check')
})
demo('SaveButton', 'show pending state and append one status update', async ({ b, input, role }) => {
  await input('Status note').fill('Pilot at 50%')
  await b('Save update').click()
  await expect(b('Saving…')).toBeDisabled()
  await expect(role('region', 'Activity')).toContainText('Pilot at 50%')
  await expect(b('Save update')).toBeDisabled()
})
demo('TooltipLink', 'inspect and follow the project tracking link', async ({ b, role, page }) => {
  await b('Blocked by Processor approval').click()
  const link = role('link', 'View project tracking')
  await link.hover()
  await expect(role('tooltip')).toContainText('Inspect milestones')
  await link.click()
  await expect(page.locator('#tracking')).toBeInViewport()
})
demo('Status', 'move to Completed and save the new stage', async ({ b, option, role }) => {
  await b('Workflow stage, In Progress').click()
  await option('Completed').click()
  await b('Save update').click()
  await expect(role('region', 'Activity')).toContainText('Completed · Pilot')
})
demo('StageIcon', 'show Completed in green and Canceled in red', async ({ b, s, option }) => {
  await expect(s.locator('svg[data-state="In Progress"]').first()).toBeVisible()
  const light = process.env.SPAN_TEST_THEME === 'light'
  for (const [stage, color] of [
    ['Completed', light ? 'rgb(7, 116, 83)' : 'rgb(104, 194, 165)'],
    ['Canceled', light ? 'rgb(180, 35, 24)' : 'rgb(234, 136, 134)'],
  ]) {
    await b(/^Workflow stage,/).click()
    await expect(option(stage).locator('svg').first()).toHaveCSS('color', color)
    await option(stage).click()
    await expect(s.locator(`.state svg[data-state="${stage}"]`)).toHaveCSS('color', color)
  }
})
demo('InlineText', 'commit a title on blur', async ({ input, s, key }) => {
  await input('Title').fill('Check the index')
  await key('Tab')
  await expect(s).toContainText('Updated in this preview')
  await expect(input('Title')).toHaveValue('Check the index')
})
demo('Peek', 'open the issue from preview and focus its title', async ({ b, d, input }) => {
  await b('Preview').click()
  await expect(d).toContainText('ENG-42')
  await b(/^Open/, d).click()
  await expect(input('Title')).toBeFocused()
})
demo('TaskProperties', 'keep each priority icon color after selection', expectPriorityColors)
demo('IssueTools', 'choose then remove a reaction', async ({ b, input }) => {
  await b('Add reaction').click()
  await input('Search emojis').fill('sparkling heart')
  await b('sparkling heart').click()
  await b('Remove reaction 💖').click()
  await expect(b('Remove reaction 💖')).toHaveCount(0)
})
demo('IssueActivity', 'post a comment and reply', async ({ b, input, s }) => {
  await input('Comment').fill('Check the indexing queue')
  await b('Submit comment').click()
  await expect(s).toContainText('Check the indexing queue')
  await input('Reply').fill('Queue is clear')
  await b('Submit reply').click()
  await expect(s).toContainText('Queue is clear')
})
demo('AttachButton', 'attach a generated text fixture in memory', async ({ b, page, role }) => {
  const file = page.waitForEvent('filechooser')
  await b('Attach images, files, or videos').first().click()
  await (await file).setFiles({ name: 'fixture.txt', mimeType: 'text/plain', buffer: Buffer.from('sample') })
  await expect(role('link', /fixture.txt/)).toHaveAttribute('href', /^data:/)
})
demo('TaskAttachments', 'remove a sample file and restore it on reset', async ({ b, role }) => {
  await b('Remove checklist.txt').click()
  await expect(role('link', /checklist.txt/)).toHaveCount(0)
  await b('Reset').click()
  await expect(role('link', /checklist.txt/)).toBeVisible()
})
demo('IssueIcon', 'open the reaction icon and dismiss with Escape', async ({ b, input, key }) => {
  const trigger = b('Add reaction')
  await expect(trigger.locator('svg')).toBeVisible()
  await trigger.press('Enter')
  await expect(input('Search emojis')).toBeVisible()
  await key('Escape')
  await expect(trigger).toBeFocused()
})
demo('TaskIcon', 'activate the attachment icon and cancel the file chooser', async ({ b, page }) => {
  const icon = b('Attach images, files, or videos').first().locator('svg')
  const file = page.waitForEvent('filechooser')
  await icon.click()
  const chooser = await file
  expect(chooser.isMultiple()).toBe(true)
  await chooser.setFiles([])
  await expect(b('Remove checklist.txt')).toBeVisible()
})
demo('Anchor', 'navigate to project tracking', async ({ role, page }) => {
  await role('link', /Project tracking/).click()
  await expect(page).toHaveURL(/#tracking$/)
  await expect(page.locator('#tracking')).toBeInViewport()
})
demo(
  'TwoToneIcon',
  'compare navigation, records, workflow and actions at each size',
  async ({ s, tab, role, page }) => {
    const icon = role('group', 'Destinations')
      .getByText('My tasks', { exact: true })
      .locator('svg.ds-two-tone')
    await expect(icon).toHaveAttribute('aria-hidden', 'true')
    for (const size of [18, 24, 16]) {
      await tab(size + ' px').click()
      await expect(icon).toHaveCSS('width', size + 'px')
      await expect(icon).toHaveCSS('height', size + 'px')
      const [base, check] = await icon
        .locator('path')
        .evaluateAll((paths) =>
          paths.map((path) => ({
            width: path.getBoundingClientRect().width,
            fill: getComputedStyle(path).fill,
          })),
        )
      expect(base.width / size).toBeCloseTo(0.75)
      expect(check.width / size).toBeGreaterThan(0.33)
      expect(check.width).toBeLessThan(base.width)
      expect(check.fill).not.toBe(base.fill)
    }
    await expect(role('group', 'Actions').locator('.ds-two-tone')).toHaveCount(0)
    await expect(role('group', 'Task status').locator('svg[data-state="Planned"]')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    await tab('24 px').click()
    expect(await s.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  },
)
demo('Button', 'apply the edited preview title', async ({ input, b, role }) => {
  await input('Project').fill('Apply changes')
  await b('Update preview').click()
  await expect(role('heading', 'Apply changes')).toBeVisible()
})
demo('Field', 'click the Project label to focus the field', async ({ text, input }) => {
  await text('Project').click({ position: { x: 8, y: 7 } })
  await expect(input('Project')).toBeFocused()
})
demo('Input', 'reject a blank required project and then accept a name', async ({ b, input, role }) => {
  const title = input('Project')
  await title.fill('')
  await b('Update preview').click()
  await expect(title).toBeFocused()
  await title.fill('Cache improvements')
  await title.press('Enter')
  await expect(role('status')).toContainText('Cache improvements')
})
demo('TextArea', 'submit a multiline note', async ({ input, b, role }) => {
  await input('Notes').fill('First item\nSecond item')
  await b('Update preview').click()
  await expect(role('status')).toContainText('First item Second item')
})
demo('MotionButton', 'hover, focus and reset with Space', async ({ input, b }) => {
  await input('Project').fill('Draft')
  await b('Reset').hover()
  await b('Reset').press('Space')
  await expect(input('Project')).toHaveValue('Search migration')
})
demo('Panel', 'edit and reset the form in its named region', async ({ input, b, s }) => {
  await expect(s).toHaveAccessibleName('Form controls')
  await input('Notes').fill('Replace old indexes')
  await b('Update preview').click()
  await expect(s).toContainText('Replace old indexes')
  await b('Reset').click()
  await expect(s).not.toContainText('Replace old indexes')
})
demo('Pill', 'change the label and its tone', async ({ b, option, s }) => {
  await b('Label tone, Positive').click()
  await option('Negative').click()
  await expect(s.locator('[data-tone=negative]')).toHaveText('Overdue')
})
demo('ProgressBar', 'apply a new percentage then restore 50 percent', async ({ role, b, option }) => {
  const bar = role('progressbar', 'Project progress')
  await b('Progress, 50%').click()
  await option('75%').click()
  await b('Update preview').click()
  await expect(bar).toHaveAttribute('aria-valuenow', '75')
  await b('Reset').click()
  await expect(bar).toHaveAttribute('aria-valuenow', '50')
})
demo('SpanBrand', 'activate the loaded logo inside the tracking link', async ({ role, page }) => {
  const logo = role('img', 'Span')
  await expect.poll(() => logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await logo.click()
  await expect(page).toHaveURL(/#tracking$/)
})
