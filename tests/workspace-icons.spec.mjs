import { expect, test } from '@playwright/test'
import { recordGlyphs, workspaceGlyphs } from '../src/design-system/workspaceGlyphs.ts'
import { templates } from '../src/domains/workspace/automation.ts'
import { draftItem, emptyWorkspace } from '../src/workspace.ts'

const sample = {
  ...emptyWorkspace,
  items: [
    { ...draftItem('stakeholder'), id: 'partner', title: 'Product lead' },
    { ...draftItem('issue'), id: 'plan', title: 'Review rollout', status: 'Planned' },
    { ...draftItem('issue'), id: 'done', title: 'Check analytics', status: 'Completed' },
  ],
}

// Exercise the real workspace UI without a backend or provider connections.
test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(baseURL).origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const reply = (json) => route.fulfill({ json, headers: { ETag: '"1"' } })
    if (/^\/api\/v1\/workspaces\/(example|personal)$/.test(url.pathname))
      return reply({ revision: 1, data: sample })
    if (url.pathname.endsWith('/ai-sync/automations'))
      return reply({
        version: 1,
        available: [],
        rules: [],
        active: null,
        pending: 0,
        stage: '',
        offset: 'UTC',
      })
    if (url.pathname.endsWith('/outbound')) return reply({ version: 1, jobs: [], history: [] })
    return route.fulfill({ status: 503, json: { title: 'Offline' } })
  })
})

async function artwork(icon, glyph) {
  await expect(icon).toBeVisible()
  await expect(icon).toHaveAttribute('aria-hidden', 'true')
  await expect(icon.locator(':scope > path')).toHaveAttribute('d', glyph.accent)
  return icon.locator('path').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')))
}

test('Workspace icons — stakeholder shortcuts, sidebar, commands and headers agree', async ({ page }) => {
  const sidebar = page.getByRole('navigation', { name: 'Main navigation' })
  for (const [label, glyph] of [
    ['Decision', recordGlyphs.decision],
    ['Commitment', recordGlyphs.commitment],
  ]) {
    await page.goto('/?example&role=em#/stakeholders/partner')
    const destination = label + 's'
    const link = sidebar.getByRole('link', { name: destination, exact: true })
    const expected = await artwork(link.locator('.ds-two-tone'), glyph)
    const shortcut = page.getByRole('button', { name: label, exact: true })
    expect(await artwork(shortcut.locator('.ds-two-tone'), glyph)).toEqual(expected)
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: 'Command menu' }).fill('Go to ' + destination)
    const command = page.getByRole('option', { name: new RegExp('Go to ' + destination) })
    expect(await artwork(command.locator('.ds-two-tone'), glyph)).toEqual(expected)
    await command.click()
    await expect(link).toHaveAttribute('aria-current', 'page')
    expect(await artwork(page.locator('header.topbar > .ds-two-tone'), glyph)).toEqual(expected)
  }
})

test('Workspace icons — Explorer distinguishes planned and completed tasks by shape and name', async ({
  page,
}) => {
  await page.goto('/?example&role=em#/knowledge')
  await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
  for (const [title, status] of [
    ['Review rollout', 'Planned'],
    ['Check analytics', 'Completed'],
  ]) {
    const row = page.getByRole('button', { name: new RegExp(title) })
    await expect(row).toHaveAccessibleName(new RegExp(status))
    const icon = row.getByRole('img', { name: 'Task, ' + status })
    await expect(icon.locator('circle')).toHaveCount(1)
    await expect(icon.locator('path')).toHaveCount(status === 'Completed' ? 1 : 0)
  }
  await page.getByRole('tab', { name: 'Quality', exact: true }).click()
  await page.getByLabel('Search findings').fill('No matching finding')
  await artwork(page.locator('.ds-empty > .ds-two-tone'), workspaceGlyphs.quality)
})

test('Workspace icons — automation templates share a neutral foreground at both widths', async ({ page }) => {
  await page.goto('/?role=em#/integrations')
  const board = page.getByRole('group', { name: 'Automations', exact: true })
  await board.getByRole('button', { name: 'Templates', exact: true }).click()
  const icons = board.locator('.auto-template .auto-icon > .ds-two-tone')
  await expect(icons).toHaveCount(templates.length)
  for (const width of [1320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const icon of await icons.all()) {
      await expect(icon).toBeVisible()
      await expect(icon).toHaveAttribute('aria-hidden', 'true')
    }
    const colors = await icons.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).color))
    expect(new Set(colors).size).toBe(1)
    expect(colors[0]).toMatch(/^rgb\((\d+), \1, \1\)$/)
  }
})
