// Run against the built client with isolated example responses.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
const data = exampleData('2026-12-26')
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 5346 } })
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/api/**', (r) => {
    if (r.request().method() !== 'GET') return r.abort()
    const json = r.request().url().endsWith('/workspaces/example') ? { revision: 1, data } : []
    return r.fulfill({ json, headers: { ETag: '"1"' } })
  })
  const base = server.resolvedUrls.local[0] + '?example&role=em#/'
  const graph = page.getByRole('group', { name: 'Workspace knowledge' })
  const points = graph.locator('[data-node]')
  const ids = () => points.evaluateAll((nodes) => nodes.map((n) => n.dataset.node))
  const links = graph.locator('.ds-radial-links path')
  await page.goto(base + 'knowledge')
  await expect(points.first()).toBeVisible()
  const expected = await ids()
  const edges = await links.count()
  await page.goto(base + 'home')
  const home = page.getByRole('region', { name: 'Knowledge graph' })
  await expect(home).toBeVisible()
  await expect(points).toHaveCount(expected.length)
  assert.deepEqual(await ids(), expected)
  await expect(links).toHaveCount(edges)
  const rows = page.locator('.mg-main article')
  await expect(rows).toHaveCount(5)
  await expect(page.getByRole('region', { name: 'Needs attention' })).toHaveCount(0)
  const preview = graph.locator('.ds-radial-highlight[data-preview]')
  const risk = rows.getByRole('button', { name: /Risk Provider certification pending/ })
  const reminder = rows.getByRole('button', { name: /Choose the cutover window/ })
  const geometry = () =>
    graph.evaluate((svg) => [
      svg.getAttribute('viewBox'),
      ...Array.from(svg.querySelectorAll('[data-node]'), (node) => node.style.transform),
    ])
  const overview = await geometry()
  const background = graph.locator('.ds-radial-background')
  const overlays = graph.locator('.ds-radial-preview')
  // Observe actual rendered frames, independent of whether Motion uses WAAPI or JS.
  const sample = await graph.evaluateHandle((svg) => {
    const phases = new Set()
    let frame
    function collect() {
      const layers = [...svg.querySelectorAll('.ds-radial-preview')]
      for (const layer of layers) {
        const opacity = Number(getComputedStyle(layer).opacity)
        if (opacity > 0 && opacity < 1) phases.add(layer.hasAttribute('data-preview') ? 'enter' : 'exit')
      }
      if (layers.length > 1) phases.add('switch')
      frame = requestAnimationFrame(collect)
    }
    collect()
    return () => {
      cancelAnimationFrame(frame)
      return [...phases].sort()
    }
  })
  await risk.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'processor')
  await expect(preview).toHaveCSS('opacity', '1')
  await expect(background).toHaveCSS('opacity', '0.22')
  await expect(preview.locator('path').first()).toBeVisible()
  await expect(preview.locator('g circle').first()).toBeVisible()
  assert.deepEqual(await geometry(), overview)
  await expect(graph.locator('[aria-pressed="true"]')).toHaveCount(0)
  if (process.env.CAPTURE)
    await page.screenshot({
      path: process.env.CAPTURE + '/home-priority-hover.png',
      clip: { x: 0, y: 0, width: 1280, height: 570 },
    })
  await reminder.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'pay-cutover')
  await expect(preview).toHaveCSS('opacity', '1')
  await expect(overlays).toHaveCount(1)
  await rows.getByRole('button', { name: /Release management/ }).hover()
  await expect(preview).toHaveCount(0)
  await expect(overlays).toHaveCount(0)
  await expect(background).toHaveCSS('opacity', '1')
  assert.deepEqual(await sample.evaluate((stop) => stop()), ['enter', 'exit', 'switch'])
  assert.deepEqual(await geometry(), overview)
  await expect(graph.locator('[data-node="release-owner"]')).toHaveCount(0)
  await reminder.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'pay-cutover')
  await page.mouse.move(5, 5)
  await expect(preview).toHaveCount(0)
  await risk.click()
  const impact = page.locator('.mg-related')
  const entries = impact.locator('.mg-work-label > span')
  await expect(rows.getByText('Potential impact · 10')).toBeVisible()
  const trace = rows.getByText('Root cause trace', { exact: true })
  await expect(trace).toHaveCount(0)
  await expect(rows.getByText('No upstream cause confirmed.')).toHaveCount(0)
  await expect(rows.getByText(/^Linked (tasks|commitments)$/)).toHaveCount(0)
  await expect(risk).toContainText('10 affected · 4 overdue')
  await expect(entries).toHaveCount(6)
  const linked = impact.getByRole('button', { name: /Replay failed payment callbacks/ })
  await linked.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'pay-retries')
  await rows.getByRole('button', { name: 'Show 4 more' }).click()
  await expect(entries).toHaveCount(10)
  assert.equal(new Set(await entries.allTextContents()).size, 10)
  await rows.getByRole('button', { name: 'Show paths' }).click()
  await expect(impact).toContainText('puts at risk Payment migration')
  await rows.getByRole('button', { name: 'Hide paths' }).click()
  await rows.getByRole('button', { name: 'Show less' }).click()
  await expect(entries).toHaveCount(6)
  await risk.click()
  await page.mouse.move(5, 5)
  await risk.press('Tab')
  await expect(preview).toHaveAttribute('data-highlight', 'ops-incident-0')
  await page.keyboard.press('Shift+Tab')
  await expect(preview).toHaveAttribute('data-highlight', 'processor')
  await risk.blur()
  await expect(preview).toHaveCount(0)
  const task = graph.locator('[data-node="pay-retries"]')
  const dot = task.locator('.ds-radial-dot')
  const red = 'rgb(255, 80, 87)'
  await expect(dot).toHaveCSS('fill', red)
  const pulse = task.locator('.ds-radial-alert-pulse')
  await expect(pulse).toHaveCSS('stroke', red)
  await expect(pulse).toHaveCSS('animation-name', 'radial-alert-pulse')
  assert.equal(
    await home.locator('.mg-alert-count').evaluate((el) => getComputedStyle(el, '::before').backgroundColor),
    red,
  )
  await expect(graph.locator('[data-node="migrate"] .ds-radial-dot')).not.toHaveCSS('fill', red)
  assert.equal(
    await task.evaluate((el) =>
      el.getAnimations({ subtree: true }).some((a) => a.effect.getTiming().iterations === Infinity),
    ),
    true,
  )
  await expect(graph.locator('[data-node="migrate"] .ds-radial-alert-pulse')).toHaveCount(0)
  await expect(task).toHaveAttribute('aria-description', /Needs attention/)
  await expect(graph.locator('[data-node="one"]')).toHaveCount(0)
  const box = await graph.getAttribute('viewBox')
  await task.hover()
  await expect(graph).toHaveAttribute('viewBox', box)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => (window.copiedName = text) },
    })
  })
  await task.click({ button: 'right' })
  await expect(home.getByRole('menuitem', { name: 'Open record' })).toBeVisible()
  await expect(task).toHaveAttribute('aria-pressed', 'false')
  await home.getByRole('menuitem', { name: 'Copy name' }).click()
  await expect(page.getByText('Name copied', { exact: true }).first()).toBeVisible()
  assert.equal(await page.evaluate(() => window.copiedName), await task.getAttribute('aria-label'))
  await task.click()
  await expect(task).toHaveAttribute('aria-pressed', 'true')
  await expect(home.locator('.mg-selected')).toContainText('Overdue')
  const sankeyWidth = () => graph.evaluate((svg) => svg.viewBox.baseVal.width)
  const fitted = await sankeyWidth()
  await home.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(sankeyWidth).toBeCloseTo(fitted / 1.35)
  await expect(task).toHaveAttribute('aria-pressed', 'true')
  await home.getByRole('button', { name: 'Fit map' }).click()
  await expect.poll(sankeyWidth).toBeCloseTo(fitted)
  await expect(task).toHaveAttribute('aria-pressed', 'true')
  await graph.locator('[data-node="migrate"]').press('Shift+F10')
  await home.getByRole('menuitem', { name: 'Ask agent' }).click()
  const projectLink = page.locator('.cp-attachment').getByRole('link', { name: /Payment migration/ })
  await expect(projectLink).toHaveAttribute('href', '#/projects/migrate')
  const homeUrl = page.url()
  await page.getByRole('button', { name: 'Remove context' }).click()
  await expect(projectLink).toHaveCount(0)
  await expect(page).toHaveURL(homeUrl)
  await expect(task).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Close chat' }).click()
  await risk.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'processor')
  await expect(preview.locator('path').first()).toBeVisible()
  await expect(task).toHaveAttribute('aria-pressed', 'true')
  await home.getByRole('button', { name: 'Back to ring' }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect
    .poll(() => pulse.evaluateAll((nodes) => nodes.flatMap((n) => n.getAnimations()).length))
    .toBe(0)
  await page.reload()
  await expect(dot).toHaveCSS('fill', red)
  await expect(task.locator('.ds-radial-alert')).toBeVisible()
  await expect(pulse).toHaveCount(0)
  await home.getByRole('tab', { name: 'Free' }).click()
  await expect(task.locator('.ds-radial-alert')).toBeVisible()
  await risk.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'processor')
  await reminder.hover()
  await expect(preview).toHaveAttribute('data-highlight', 'pay-cutover')
  assert.equal(await overlays.count(), 1)
  assert.equal(await preview.evaluate((el) => getComputedStyle(el).opacity), '1')
  assert.equal(await background.evaluate((el) => el.getAnimations().length), 0)
  await home.getByRole('tab', { name: 'Impact' }).click()
  await expect(home.getByRole('group', { name: 'Delivery impact' })).toBeVisible()
  await home.getByRole('tab', { name: 'Graph' }).click()
  await expect(task).toBeVisible()
  await risk.click()
  await expect(entries).toHaveCount(6)
  for (const width of [1440, 912, 390, 320]) {
    await page.setViewportSize({ width, height: 854 })
    await expect
      .poll(() =>
        page
          .locator('#daily-briefing, .mg-graph, .mg-graph .mg-label, .mg-work-link')
          .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
      )
      .toBe(true)
  }
  await impact.getByRole('button', { name: /Open commitment · Send the reconciliation/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Send the reconciliation report to Finance')
  await page.keyboard.press('Escape')
  await impact.getByRole('button', { name: /^Send the reconciliation/ }).press('Enter')
  await expect(rows.locator('.eb-row[aria-expanded=true]')).toContainText('Send the reconciliation report')
  await expect(page.getByRole('heading', { name: 'All priorities' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Replay failed payment callbacks' })).toHaveCount(1)
  // The commitment has a possible contributor, but only the incident has a recorded cause.
  await expect(rows.getByText('Potential impact · 10')).toHaveCount(0)
  await expect(trace).toHaveCount(0)
  await expect(rows.getByRole('button', { name: 'Show paths' })).toHaveCount(0)
  await rows.getByRole('button', { name: /Risk Elevated checkout latency/ }).click()
  await expect(trace).toBeVisible()
  await expect(rows.getByText('Recorded cause', { exact: true })).toBeVisible()
  data.items.find((r) => r.id === 'pay-retries').status = 'Completed'
  await page.reload()
  await expect(task).toBeVisible()
  await expect(task.locator('.ds-radial-alert')).toHaveCount(0)
  await expect(dot).not.toHaveCSS('fill', red)
  assert.deepEqual(errors, [])
  console.log(
    'Home matched Knowledge, priority hover and keyboard highlights, red alerts, reduced motion, focus, layouts, four widths and resolution passed.',
  )
} finally {
  await browser.close()
  await server.close()
}
