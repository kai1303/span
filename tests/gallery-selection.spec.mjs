import { expect } from '@playwright/test'
import { demo } from './gallery-browser.mjs'
demo('Dropdown', 'mark the preview project complete', async ({ role, b }) => {
  await b('Project actions').click()
  await role('menuitem', 'Mark completed').click()
  await expect(b('Status, Completed')).toBeVisible()
})
demo('MenuList', 'navigate status options by keyboard', async ({ b, key }) => {
  await b('Status, Planned').click()
  await key('End')
  await key('Enter')
  await expect(b('Status, Canceled')).toBeVisible()
})
demo('Select', 'filter stages and apply a result', async ({ role, b, option }) => {
  await b('Status, Planned').click()
  await role('combobox', 'Change status').fill('progress')
  await expect(role('option')).toHaveCount(1)
  await option('In Progress').click()
  await expect(b('Status, In Progress')).toBeVisible()
})
demo('MultiSelect', 'add two people and remove one before closing', async ({ b, option, key }) => {
  await b('Members').click()
  await option('Maya Chen').click()
  await option('Alex Kim').click()
  await expect(b('Members, Maya Chen, Alex Kim')).toBeVisible()
  await option('Maya Chen').click()
  await key('Escape')
  await expect(b('Members, Alex Kim')).toBeFocused()
})
demo('Initials', 'compare and select a two-word name', async ({ b, option }) => {
  await b('Members').click()
  await expect(option('Maya Chen')).toContainText('MC')
  await expect(option('Jordan')).toContainText('J')
  await option('Maya Chen').click()
  await expect(option('Maya Chen')).toHaveAttribute('aria-selected', 'true')
})
demo('DatePicker', 'choose and clear a date', async ({ b, s, role }) => {
  await b('Target date').click()
  const date = role('gridcell').nth(15).getByRole('button')
  const chosen = await date.getAttribute('aria-label')
  await date.click()
  await expect(s).toContainText(chosen)
  await b(/^Target date,/).click()
  await b('Clear target date').click()
  await expect(s).toContainText('No target date')
})
demo('DurationPresets', 'extend the meeting and check the end time', async ({ tab, s }) => {
  await tab('45 minutes').click()
  await expect(s).toContainText('10:30 – 11:15 · 45 min')
})
demo(
  'TimePicker',
  'apply an off-grid time that crosses midnight and cancel another edit',
  async ({ b, input, s }) => {
    await b('Start time, 10:30').click()
    await input('Exact time').fill('23:47')
    await input('Exact time').press('Enter')
    await expect(s).toContainText('23:47 – 00:17 next day')
    await b('Start time, 23:47').click()
    await input('Exact time').fill('10:07')
    await input('Exact time').press('Escape')
    await expect(b('Start time, 23:47')).toBeVisible()
  },
)
demo('SearchField', 'filter sample rows and clear the search', async ({ role }) => {
  const field = role('searchbox', 'Search sample projects')
  await field.fill('Usage')
  await expect(role('rowheader')).toHaveCount(1)
  await field.press('Escape')
  await expect(role('rowheader')).toHaveCount(2)
})
demo('FavoriteButton', 'toggle favorite by click and Space', async ({ b }) => {
  const star = b('Favorite')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await star.press('Space')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
})
demo('Tooltip', 'hover the star and dismiss the hint with Escape', async ({ b, key, s }) => {
  await b('Favorite').hover()
  await expect(s.getByRole('tooltip')).toHaveText('Add to favorites')
  await key('Escape')
  await expect(s.getByRole('tooltip')).toHaveCount(0)
})
demo('Toaster', 'undo the archive notification', async ({ b, page }) => {
  await b('Undo action').click()
  await b('Undo', page).click()
  await expect(page.getByText('Task restored', { exact: true }).first()).toBeVisible()
})
demo(
  'SpanLoading',
  'animate the workspace logo without hover and stop when loaded',
  async ({ b, role, page }) => {
    const toggle = b('Preview loading')
    const logo = role('status', 'Loading sample workspace')
    const canvas = logo.locator('canvas')
    // Exercise both ends of the random selection without relying on chance.
    for (const [sample, effect] of [
      [0, 'relief'],
      [0.99, 'constellation'],
    ]) {
      await toggle.evaluate(async (button, value) => {
        const random = Math.random
        try {
          Math.random = () => value
          button.click()
          await Promise.resolve()
        } finally {
          Math.random = random
        }
      }, sample)
      await expect(canvas).toHaveAttribute('data-effect', effect)
      const frame = () => canvas.evaluate((el) => el.toDataURL())
      const first = await frame()
      await expect.poll(async () => (await frame()) !== first).toBe(true)
      await expect(canvas).toHaveAttribute('data-effect', effect)
      await toggle.click()
      await expect(logo).toHaveCount(0)
    }

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await toggle.click()
    await expect(logo).toBeVisible()
    await expect(canvas).toHaveCount(0)
  },
)
demo('LoadingIndicator', 'show the animated icon only while pending', async ({ b, role, page }) => {
  const toggle = b('Preview loading')
  const indicator = role('status', 'Loading sample projects')
  await toggle.click()
  await expect(indicator.locator('svg')).toBeVisible()
  await expect(indicator).toHaveText('')
  await expect
    .poll(() => indicator.locator('span').evaluate((el) => getComputedStyle(el).transform))
    .not.toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/)
  await toggle.press('Space')
  await expect(indicator).toHaveCount(0)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await toggle.click()
  await expect(indicator.locator('svg')).toBeVisible()
  await expect(indicator.locator('span')).toHaveCSS('transform', 'none')
  await expect.poll(() => indicator.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
})
demo('Notice', 'recover from a simulated failure', async ({ b, s }) => {
  await b('Preview error').click()
  await expect(s).toContainText('Sample update failed')
  await b('Retry').click()
  await expect(s).not.toContainText('Sample update failed')
})
demo('EmptyState', 'recover from no matches', async ({ b, role, s }) => {
  await role('searchbox', 'Search sample projects').fill('qqzzz')
  await expect(s).toContainText('No matching projects')
  await b('Clear search').click()
  await expect(role('table', 'Sample projects')).toBeVisible()
})
demo('Disclosure', 'expand and collapse the history with Enter', async ({ b }) => {
  const control = b('Previous updates')
  await control.press('Enter')
  await expect(control).toHaveAttribute('aria-expanded', 'true')
  await control.press('Enter')
  await expect(control).toHaveAttribute('aria-expanded', 'false')
})
demo('SegmentBar', 'inspect overdue tasks for one project', async ({ b, page }) => {
  await b('Search migration overdue').click()
  await expect(page.getByText(/Search migration · 2 overdue/).first()).toBeVisible()
})
demo('DataTable', 'filter a table and verify cells in the remaining row', async ({ role }) => {
  await role('searchbox', 'Search sample projects').fill('Search')
  await expect(role('row')).toHaveCount(2)
  await expect(role('cell', 'In Progress')).toBeVisible()
})
demo('CodeBlock', 'copy highlighted source', async ({ b, page }) => {
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copiedSource = text
        },
      },
    }),
  )
  await b('Copy').click()
  await expect(b('Copied')).toBeVisible()
  expect(await page.evaluate(() => window.copiedSource)).toContain('projects.filter')
})
demo('Radio', 'sort projects by name', async ({ role }) => {
  await role('radio', 'Name').click()
  await expect(role('radio', 'Name')).toBeChecked()
  await expect(role('tabpanel', 'List').getByRole('button').first()).toContainText('Payment migration')
})
demo('Checkbox', 'verify mixed and restored parent checkbox', async ({ role }) => {
  await role('checkbox', 'Planned').click()
  await expect(role('checkbox', 'All')).toBeChecked({ indeterminate: true })
  await role('checkbox', 'All').click()
  await expect(role('checkbox', 'Planned')).toBeChecked()
})
demo('Toggle', 'include completed projects', async ({ role }) => {
  await role('switch', 'Show completed projects').click()
  await expect(role('status')).toHaveText('4 projects')
})
demo('Switcher', 'filter by date using arrow keys', async ({ tab, role }) => {
  await tab('All dates').press('ArrowRight')
  await expect(tab('30 days')).toHaveAttribute('aria-selected', 'true')
  await expect(role('status')).toHaveText('2 projects')
})
demo('LayoutIcon', 'switch from board to timeline using icon tabs', async ({ tab, role }) => {
  const row = role('tablist', 'Project layout')
  const cards = role('tablist', 'Project layout cards')
  for (const group of [row, cards]) {
    for (const name of ['List', 'Board', 'Timeline']) {
      const icon = tab(name, group).locator(':scope > .ds-two-tone')
      await expect(icon).toBeVisible()
      await expect(icon).toHaveAttribute('aria-hidden', 'true')
    }
  }
  await tab('Board', row).click()
  await expect(role('tabpanel', 'Board')).toBeVisible()
  await tab('Timeline', cards).click()
  await expect(role('tabpanel', 'Timeline')).toBeVisible()
})
demo('Collapse', 'reveal then unmount the previous update', async ({ b, text }) => {
  const copy = text(/Search migration moved into development/)
  await b('Previous updates').click()
  await expect(copy).toBeVisible()
  await b('Previous updates').click()
  await expect(copy).toHaveCount(0)
})
demo('FileChanges', 'preview and expand the file list', async ({ b, s, key }) => {
  const header = b('Edited 4 files')
  const totals = header.locator('.ar-change-stats')
  await header.hover()
  await expect(totals).toBeHidden()
  await b('Show 1 more file').click()
  await expect(totals).toHaveText('+4-0')
  await expect(totals).toBeVisible()
  await b('docs/tasks.md').hover()
  const preview = s.locator('.ar-change-preview')
  await expect(preview).toContainText('# Search tasks')
  await key('Escape')
  await expect(preview).toHaveCount(0)
  await b('Collapse files').click()
  await expect(b('docs/tasks.md')).toHaveCount(0)
})

demo('ChangeStats', 'compare the last file’s line counts with the totals', async ({ b }) => {
  const file = b('docs/tasks.md').locator('.ar-change-stats')
  await expect(file).toHaveCount(0)
  await b('Show 1 more file').click()
  await expect(file).toBeVisible()
  await expect(file.locator('span')).toHaveText(['+1', '-0'])
  const totals = b('Edited 4 files').locator('.ar-change-stats')
  await expect(totals).toBeVisible()
  await expect(totals.locator('span')).toHaveText(['+4', '-0'])
})

demo('FileDiff', 'inspect a document with the keyboard', async ({ b, s, key }) => {
  await b('docs/research.md').focus()
  await key('Tab')
  await expect(b('docs/spec.md')).toBeFocused()
  await expect(s.locator('.ar-change-preview')).toContainText('# Search spec')
  await key('Enter')
  await expect(s.locator('.ar-change-preview')).toHaveCount(0)
  await expect(s.locator('#sample-changes .ar-file-diff [data-change="add"]')).toContainText('# Search spec')
})
