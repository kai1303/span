// Run after npm run build. All workspace and sync responses are isolated fixtures.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { draftItem } from '../src/workspace.ts'

const data = exampleData()
data.items.push({ ...draftItem('document'), id: 'plan', title: 'Rollout plan' })
const claims = ['slack', 'googlemeet', 'documents', 'slack'].map((app, i) => ({
  app,
  id: 'source' + i,
  approved: i < 3,
  subjectId: 'migrate',
  objectId: 'platform',
  subject: 'Payment migration',
  object: 'Platform reliability',
  relation: 'dependsOn',
  title: ['#payments', 'Team sync', 'Rollout plan', 'Unconfirmed draft'][i],
  quote: [
    'Wait for the reliability review.',
    'The release needs the reliability work.',
    'Finish the review before rollout.',
    'Pending proposal',
  ][i],
  url: app === 'documents' ? '#/documents/plan' : 'https://example.org/' + app,
  observedAt: 1,
}))
const knowledge = {
  claims,
  available: [],
  selection: { agent: 'codex', sources: [], documents: ['plan'] },
  next: null,
  last: null,
}
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5297, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 990 }, reducedMotion: 'reduce' })
  let version = 1
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    if (r.request().method() !== 'GET') errors.push(path)
    await r.fulfill({
      json: path.endsWith('/ai-sync') ? { version, knowledge } : { revision: 1, data },
      headers: { ETag: JSON.stringify(version) },
    })
  })
  const b = (name) => page.getByRole('button', { name, exact: true })
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  await page.goto('http://127.0.0.1:5297/?role=em#/knowledge')
  await expect(tab('Review 1')).toBeVisible()
  const map = page.locator('.ds-radial-canvas')
  const checkLabels = async () => {
    await expect(map.locator('.ds-radial-names text').first()).toBeVisible()
    await expect(
      map.locator('.ds-radial-point:not([data-neighbor]) text, .ds-radial-extension text, foreignObject'),
    ).toHaveCount(0)
    await expect(page.locator('.ds-radial [role=tooltip]')).toHaveCount(0)
  }
  await checkLabels()
  await expect(map.locator('.ds-radial-hub-name')).toHaveCount(await map.locator('.ds-radial-sector').count())
  await expect(map.locator('.ds-radial-branch-name')).toHaveCount(
    await map.locator('.ds-radial-segment').count(),
  )
  await expect(map.locator('.ds-radial-hub-name').filter({ hasText: 'Delivery' })).toBeVisible()
  const status = page.locator('.kg-legend [role=status]')
  const chords = map.locator('.ds-radial-links path')
  const ambient = map.locator('.ds-radial-ambient')
  await expect(ambient).toHaveCount(0)
  const total = Number((await status.innerText()).match(/(\d+) links/)[1])
  expect(total).toBeGreaterThan(0)
  await expect(chords).toHaveCount(total)
  await expect(map).toHaveCSS('filter', 'none')
  const palette = await map.locator('.ds-radial-sector').evaluateAll((sectors) =>
    sectors.map((sector) => {
      const color = getComputedStyle(sector.querySelector('.ds-radial-segment')).stroke
      const label = getComputedStyle(sector.querySelector('.ds-radial-hub-name')).fill
      return { color, label }
    }),
  )
  const legend = await page
    .locator('.kg-legend i')
    .evaluateAll((dots) => dots.map((dot) => getComputedStyle(dot).backgroundColor))
  assert.equal(new Set(legend).size, 4)
  assert.deepEqual(
    palette,
    legend.map((color) => ({ color, label: color })),
  )
  const dots = map.locator('.ds-radial-dot')
  await expect(dots).toHaveCount(await map.locator('.ds-radial-point').count())
  await expect(map.locator('.ds-radial-point svg')).toHaveCount(0)
  const neutral = await dots.evaluateAll((items) => [
    ...new Set(items.map((dot) => getComputedStyle(dot).fill)),
  ])
  assert.equal(neutral.length, 1)
  assert.ok(!legend.includes(neutral[0]))
  const checkColors = async (paths) => {
    const colors = await paths.evaluateAll((paths) =>
      paths.map((path) => {
        const ref = path.getAttribute('stroke')?.match(/^url\(#(.+)\)$/)
        if (!ref) return [getComputedStyle(path).stroke]
        const gradient = document.getElementById(ref[1])
        return [...gradient.querySelectorAll('stop')].map((stop) => getComputedStyle(stop).stopColor)
      }),
    )
    assert.ok(colors.length > 0)
    assert.ok(colors.every((pair) => pair.length && pair.every((color) => legend.includes(color))))
    return colors
  }
  const linkColors = await checkColors(chords)
  assert.ok(linkColors.some(([start, end]) => end && start !== end))
  assert.ok(linkColors.some((pair) => pair.length === 1))
  const branch = map.locator('.ds-radial-branch-name').first()
  await expect(branch).toHaveCSS('opacity', '1')
  // Every visible chord should join two record centers, including across sectors.
  assert.ok(
    await map.evaluate((svg) => {
      const centers = [...svg.querySelectorAll('.ds-radial-point')].map(
        (point) => new DOMMatrix(point.style.transform),
      )
      return [...svg.querySelectorAll('.ds-radial-links path')].every((path) =>
        [0, path.getTotalLength()].every((distance) => {
          const p = path.getPointAtLength(distance)
          return centers.some(({ e, f }) => Math.hypot(e - p.x, f - p.y) < 0.01)
        }),
      )
    }),
  )
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/span-knowledge-ring.png' })
  const project = b('Payment migration')
  const details = page.getByRole('complementary', { name: 'Knowledge details' })
  const overlay = map.locator('.ds-radial-highlight')
  const platform = b('Platform reliability')
  const highlighted = async (node) => {
    await expect(overlay).toHaveAttribute('data-highlight', await node.getAttribute('data-node'))
    await expect(overlay.locator('path').first()).toBeVisible()
    await checkColors(overlay.locator('path'))
    await expect(status).toContainText(await node.getAttribute('aria-label'))
    await checkLabels()
  }
  const positions = () =>
    map
      .locator('.ds-radial-point')
      .evaluateAll((points) => points.map((p) => [p.getAttribute('data-node'), p.style.transform]))
  const original = await positions()
  const checkTargets = async () => {
    const missed = await map.locator('.ds-radial-hit').evaluateAll((targets) =>
      targets
        .filter((el) => {
          // Both sides of the dot must select the record. At the far edges,
          // a clickable sector label or arc may share the expanded target.
          return [-15, -8, 0, 8, 15].some((x) => {
            const p = new DOMPoint(x, 0).matrixTransform(el.getScreenCTM())
            const hit = document.elementFromPoint(p.x, p.y)
            if (Math.abs(x) === 15 && hit?.closest('.ds-radial-sector [role=button]')) return false
            return hit?.closest('[data-node]') !== el.parentElement
          })
        })
        .map((el) => el.parentElement.getAttribute('aria-label')),
    )
    assert.deepEqual(missed, [])
    await expect(map.locator('.ds-radial-hit')).toHaveCount(original.length)
  }
  await checkTargets()
  const checkSectorFocus = async () => {
    const overview = await map.getAttribute('viewBox')
    const operations = b('Focus Operations')
    await operations.click()
    await expect(operations).toHaveAttribute('aria-pressed', 'true')
    await expect(operations).toHaveCSS('outline-style', 'none')
    await expect(map).not.toHaveAttribute('viewBox', overview)
    await expect(map.locator('.ds-radial-links path[opacity="0.12"]').first()).toBeAttached()
    const members = map.locator('.ds-radial-point').filter({ visible: true })
    const clipped = await members.evaluateAll((nodes) => {
      const canvas = nodes[0].ownerSVGElement.getBoundingClientRect()
      return nodes
        .filter((n) => {
          if (getComputedStyle(n).opacity !== '1') return false
          const box = n.getBoundingClientRect()
          return (
            box.left < canvas.left ||
            box.top < canvas.top ||
            box.right > canvas.right ||
            box.bottom > canvas.bottom
          )
        })
        .map((n) => n.getAttribute('aria-label'))
    })
    assert.deepEqual(clipped, [])
    const first = map.locator('.ds-radial-point[tabindex="0"]')
    await expect(first).toHaveCSS('opacity', '1')
    await first.press('ArrowLeft')
    await expect(map.locator('.ds-radial-point:focus')).toHaveCSS('opacity', '1')
    await expect(map.locator('.ds-radial-point:focus')).toHaveCSS('outline-style', 'solid')
    await page.keyboard.press('Escape')
    await expect(map).toHaveAttribute('viewBox', overview)
    await expect(operations).toHaveAttribute('aria-pressed', 'false')
  }
  const flow = map.locator('.ds-flow-headings')
  const flat = async (name) => {
    await expect(flow).toBeVisible()
    await expect(map).toBeVisible()
    await expect(map.locator('.ds-radial-names')).toBeHidden()
    if (name === 'Projects') await expect(flow).toContainText(name)
    else await expect(b(name)).toHaveAttribute('data-stage', '0')
    await expect(map.locator('[data-marker]')).toHaveCount(await dots.count())
    await expect(map.locator('[data-lane]')).toHaveCount(await chords.count())
    await expect(b('Back to ring')).toBeInViewport()
    assert.ok(await map.evaluate((el) => el.clientWidth <= el.parentElement.clientWidth))
  }
  const focused = async (node) => {
    await expect(node).toHaveAttribute('data-center', 'true')
    await expect(details).toHaveCount(0)
    await checkLabels()
    await expect(map.locator('.ds-radial-extension, .ds-radial-stem')).toHaveCount(0)
    await expect
      .poll(() =>
        map.evaluate((svg) => {
          const box = svg.getBoundingClientRect()
          const pixel = svg.viewBox.baseVal.width / box.width
          const overview = Math.max(1212 / box.width, 760 / box.height)
          return pixel / overview
        }),
      )
      .toBeLessThan(1)
    await expect(node).toBeInViewport()
    await expect(map.locator('.ds-radial-links path')).toHaveCount(total)
    await expect(map.locator('.ds-radial-sector')).toHaveCount(0)
    await expect(map.locator('.ds-radial-point')).toHaveCount(original.length)
    const spokes = await map.locator('.ds-radial-spoke').count()
    expect(spokes).toBeGreaterThan(0)
    await checkColors(map.locator('.ds-radial-spoke'))
    await expect(map.locator('[data-neighbor]')).toHaveCount(spokes)
    await expect
      .poll(async () => {
        const rect = await node.boundingBox()
        const box = await map.boundingBox()
        return Math.hypot(
          rect.x + rect.width / 2 - box.x - box.width / 2,
          rect.y + rect.height / 2 - box.y - box.height / 2,
        )
      })
      .toBeLessThan(1)
    await expect(map.locator('.ds-radial-pulse')).toHaveCount(0)
  }
  const projectDot = project.locator('.ds-radial-dot')
  const initialSize = (await projectDot.boundingBox()).width
  const before = await map.getAttribute('viewBox')
  await project.hover()
  await highlighted(project)
  await expect(projectDot).toHaveCSS('fill', 'rgb(255, 255, 255)')
  expect((await projectDot.boundingBox()).width).toBeGreaterThan(initialSize)
  // Stay on the same dot beyond the old 380 ms hover-to-center delay.
  await new Promise((resolve) => setTimeout(resolve, 550))
  await highlighted(project)
  await expect(map).toHaveAttribute('viewBox', before)
  await expect(map.locator('[data-center]')).toHaveCount(0)
  await expect(details).toHaveCount(0)
  assert.deepEqual(await positions(), original)
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/span-knowledge-hover.png' })
  await page.mouse.move(1, 1)
  await expect(overlay).toHaveCount(0)
  await project.press('ArrowRight')
  await expect(platform).toBeFocused()
  await highlighted(platform)
  await expect(map).toHaveAttribute('viewBox', before)
  await expect(details).toHaveCount(0)
  await page.keyboard.press('Enter')
  await flat('Platform reliability')
  await page.keyboard.press('Escape')
  await expect(map).toHaveAttribute('viewBox', before)
  const canvasBefore = await map.boundingBox()
  // Click outside the visible dot, inside the enlarged target.
  const edge = await project.evaluate((el) => {
    const point = new DOMPoint(8, 0).matrixTransform(el.getScreenCTM())
    return { x: point.x, y: point.y }
  })
  await page.mouse.click(edge.x, edge.y)
  await flat('Payment migration')
  assert.deepEqual(
    (await positions()).map(([id]) => id),
    original.map(([id]) => id),
  )
  await expect(chords).toHaveCount(total)
  const context = map.locator('[data-stage="2"]:not([data-unlinked])')
  const misses = await map.locator('[data-marker]').evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const p = new DOMPoint(0, 0).matrixTransform(node.getScreenCTM())
        return document.elementFromPoint(p.x, p.y)?.closest('[data-node]') !== node
      })
      .map((node) => node.getAttribute('aria-label')),
  )
  assert.deepEqual(misses, [])
  await expect(map.locator('[data-marker] title')).toHaveCount(original.length)
  await project.press('ArrowRight')
  await expect(map.locator('.ds-radial-point:focus')).toHaveAttribute('data-stage', '1')
  await page.keyboard.press('ArrowLeft')
  await expect(project).toBeFocused()
  await expect(flow).toContainText('Evidence')
  await expect(flow).toContainText('Owner')
  const links = Number((await status.innerText()).match(/(\d+) links/)[1])
  await expect(map.locator('[data-direct]')).toHaveCount(links)
  assert.equal(await project.evaluate((node) => node.getAnimations().length), 0)
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/span-knowledge-focus.png' })
  await b('Leo Tran').click()
  await flat('Leo Tran')
  const next = context.first()
  const nextId = await next.getAttribute('data-node')
  const nextName = await next.getAttribute('aria-label')
  await next.hover()
  await expect(status).toContainText(nextName)
  await next.click()
  await expect(map.locator('[aria-pressed=true]')).toHaveAttribute('data-node', nextId)
  await page.keyboard.press('Escape')
  await expect(flow).toHaveCount(0)
  assert.deepEqual(await positions(), original)
  assert.deepEqual(await map.boundingBox(), canvasBefore)
  const projects = b('Focus Projects')
  const missedArcs = await map.locator('.ds-radial-segment').evaluateAll((arcs) =>
    arcs
      .filter((arc) =>
        [0.08, 0.5, 0.92].some((t) => {
          const point = arc.getPointAtLength(arc.getTotalLength() * t).matrixTransform(arc.getScreenCTM())
          return (
            document.elementFromPoint(point.x, point.y)?.closest('.ds-radial-branch') !== arc.parentElement
          )
        }),
      )
      .map((arc) => arc.parentElement.getAttribute('aria-label')),
  )
  assert.deepEqual(missedArcs, [])
  await projects.locator('.ds-radial-branch-hit').click()
  await flat('Projects')
  await project.click()
  await flat('Payment migration')
  await b('Back to ring').click()
  await projects.locator('.ds-radial-branch-name').click()
  await flat('Projects')
  await b('Back to ring').click()
  await expect(details).toHaveCount(0)
  await b('Zoom in').click()
  await expect(map).not.toHaveAttribute('viewBox', before)
  await checkLabels()
  await b('Fit map').click()
  await expect(map).toHaveAttribute('viewBox', before)
  await checkSectorFocus()
  const bounds = await map.boundingBox()
  await page.mouse.move(bounds.x + 50, bounds.y + 100)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 90, bounds.y + 110, { steps: 4 })
  await page.mouse.up()
  await expect(map).not.toHaveAttribute('viewBox', before)
  await b('Fit map').click()
  await b('Payment migration').click()
  await flat('Payment migration')
  await tab('Explorer').click()
  await expect(details.getByRole('link')).toHaveCount(3)
  await expect(details).toContainText('Move payment processing')
  await expect(details).toContainText('In Progress')
  await expect(details.getByText(/Pending proposal/)).toHaveCount(0)
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + '/span-knowledge-evidence.png' })
  await details.getByRole('button', { name: /Owner Leo Tran/ }).click()
  await expect(details.getByRole('heading', { name: 'Leo Tran' })).toBeVisible()
  await b('Show on graph').click()
  await flat('Leo Tran')
  await tab('Free').click()
  await focused(b('Leo Tran'))
  await expect(dots).toHaveCount(original.length)
  await expect(map.locator('[data-name="migrate"]')).toBeVisible()
  const collisions = await map.evaluate((svg) => {
    const names = [...svg.querySelectorAll('[data-name]')].map((el) => el.getBoundingClientRect())
    const dots = [...svg.querySelectorAll('.ds-radial-dot')].map((el) => el.getBoundingClientRect())
    return names.filter((a, i) =>
      [...dots, ...names.slice(i + 1)].some(
        (b) => a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y,
      ),
    ).length
  })
  assert.equal(collisions, 0)
  const freeView = await map.getAttribute('viewBox')
  const freeTarget = map.locator('[data-center]')
  await freeTarget.hover()
  await highlighted(freeTarget)
  await expect(map).toHaveAttribute('viewBox', freeView)
  await focused(b('Leo Tran'))
  await tab('Ring').click()
  await flat('Leo Tran')
  const otherTitle = 'Payment migration'
  await project.press('Enter')
  await flat(otherTitle)
  await expect(details).toHaveCount(0)
  await tab('Explorer').click()
  await expect(details.getByRole('heading', { name: otherTitle, exact: true })).toBeVisible()
  await b('Close details').click()
  await tab('Review 1').click()
  await expect(page.getByText(/Pending proposal/)).toBeVisible()
  await tab('Explorer').click()
  const search = page.getByRole('searchbox', { name: 'Search knowledge' })
  await search.fill('pending proposal')
  await expect(page.getByText(/No matches/)).toBeVisible()
  await search.fill('Rollout plan')
  await page.getByRole('button', { name: /^Rollout plan document/ }).click()
  await b('Show on graph').click()
  await flat('Rollout plan')
  await search.fill('')
  for (const width of [944, 320, 390]) {
    await page.setViewportSize({ width, height: 854 })
    await page.mouse.move(0, 0)
    await expect(status).toContainText(/nodes · \d+ links/)
    const filter = await page.locator('.kg-legend button').first().boundingBox()
    const counts = await status.boundingBox()
    assert.ok(counts.y >= filter.y && counts.y + counts.height <= filter.y + filter.height)
    assert.ok(await status.locator('span').evaluate((el) => el.scrollWidth <= el.clientWidth))
    const overview = await map.boundingBox()
    await checkTargets()
    await project.hover()
    await expect(status).toContainText('Payment migration')
    assert.deepEqual(await map.boundingBox(), overview)
  }
  await b('Payment migration').press('Enter')
  await flat('Payment migration')
  await expect(map.locator('[data-marker]')).toHaveCount(original.length)
  await expect(map.locator('[data-lane]')).toHaveCount(total)
  assert.ok(await page.locator('.kg-page').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await b('Back to ring').click()
  await expect(details).toHaveCount(0)
  await expect(branch).toHaveCSS('opacity', '0')
  await checkSectorFocus()
  await b('Zoom in').click()
  await b('Zoom in').click()
  await expect(branch).toHaveCSS('opacity', '1')
  await b('Fit map').click()
  await b('Delivery').click()
  await expect(b('Leo Tran')).toHaveCount(0)
  await b('Delivery').click()
  await expect(b('Leo Tran')).toHaveCount(1)
  // Background sync while inspecting a record must preserve manual navigation.
  await page.setViewportSize({ width: 1440, height: 990 })
  const addEvidence = async (count) => {
    version++
    const size = await map.locator('.ds-radial-point').count()
    for (let i = 0; i < count; i++) {
      const id = 'new' + claims.length
      claims.push({ ...claims[0], id, title: id, quote: id, url: 'https://example.org/' + id })
    }
    await b('Refresh knowledge').click()
    await expect(map.locator('.ds-radial-point')).toHaveCount(size + count)
    await expect(project).toHaveAttribute('aria-pressed', 'true')
    await checkLabels()
    await expect(details).toHaveCount(0)
  }
  await project.click()
  await flat('Payment migration')
  await tab('Free').click()
  await focused(project)
  const focusedView = await map.getAttribute('viewBox')
  await b('Zoom in').click()
  await expect(map).not.toHaveAttribute('viewBox', focusedView)
  const zoomed = await map.getAttribute('viewBox')
  await addEvidence(1)
  await expect(map).toHaveAttribute('viewBox', zoomed)
  await tab('Ring').click()
  await flat('Payment migration')
  await tab('Free').click()
  await expect(map.locator('.ds-radial-links')).toHaveCount(1)
  await checkColors(map.locator('.ds-radial-spoke'))
  const freePositions = new Map(await positions())
  await expect(map).not.toHaveAttribute('viewBox', zoomed)
  const beforePan = await map.getAttribute('viewBox')
  const box = await map.boundingBox()
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 90, box.y + 70, { steps: 5 })
  await page.mouse.up()
  await expect(map).not.toHaveAttribute('viewBox', beforePan)
  const panned = await map.getAttribute('viewBox')
  await addEvidence(5)
  await expect(map).toHaveAttribute('viewBox', panned)
  const updated = new Map(await positions())
  assert.equal(updated.get('migrate'), freePositions.get('migrate'))
  for (const id of freePositions.keys()) assert.ok(updated.has(id))
  await expect(map.locator('[data-node="evidence:new4"]')).toHaveAttribute('data-neighbor', 'true')
  await b('Fit map').click()
  await expect(map.locator('[data-center]')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  await expect(ambient).toHaveCount(6)
  // The ring's own dots and paths travel both ways. A canvas crossfade can't pass.
  const verifyTravel = async (selector) => {
    const moved = await map.evaluate((svg, selector) => {
      const node = svg.querySelector('[data-node="migrate"]')
      const link = svg.querySelector(selector)
      return [
        [node, 'transform'],
        [link, 'd'],
      ].map(([el, property]) => {
        const animation = el.getAnimations().find((a) => a.transitionProperty === property)
        if (!animation) return false
        animation.pause()
        const values = [0, 0.5, 1].map((t) => {
          animation.currentTime = t * animation.effect.getTiming().duration
          return getComputedStyle(el).getPropertyValue(property)
        })
        animation.finish()
        return new Set(values).size === 3
      })
    }, selector)
    assert.deepEqual(moved, [true, true])
  }
  const start = await positions()
  const count = await chords.count()
  await project.click()
  await verifyTravel('[data-lane]')
  await flat('Payment migration')
  await expect(chords).toHaveCount(count)
  await expect(map.locator('.ds-radial-point')).toHaveCount(start.length)
  await expect(flow).toHaveCSS('opacity', '1')
  await expect(overlay).toHaveCount(0)
  await context.first().hover()
  await expect(overlay).toBeVisible()
  await b('Back to ring').click()
  await verifyTravel('.ds-radial-links path')
  assert.deepEqual(await positions(), start)
  await project.click()
  await flat('Payment migration')
  await tab('Free').click()
  await expect(map.locator('.ds-radial-pulse').first()).toHaveCSS('stroke', 'rgb(255, 255, 255)')
  await checkColors(map.locator('.ds-radial-spoke'))
  await expect(ambient).toHaveCount(3)
  const pulse = ambient.first().locator('path').last()
  await expect(pulse).toHaveCSS('stroke', 'rgb(255, 255, 255)')
  const route = await pulse.getAttribute('d')
  await ambient.first().evaluate((g) => {
    const animation = g.getAnimations()[0]
    animation.playbackRate = 8
  })
  await expect(pulse).not.toHaveAttribute('d', route)
  const spokes = await map
    .locator('.ds-radial-spoke')
    .evaluateAll((paths) => paths.map((p) => p.getAttribute('d')))
  assert.ok(spokes.includes(await pulse.getAttribute('d')))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await page.setViewportSize({ width: 390, height: 844 })
  const trace = page.locator('.kt')
  await b('Trace connections').click()
  await b('Starting point').click()
  await page.getByRole('option', { name: /^Payment migration · project/i }).click()
  await b('Destination').click()
  await page.getByRole('option', { name: /^Ledger · service/i }).click()
  await expect(trace).toContainText('Shortest path · 2 links')
  await b('Swap endpoints').click()
  await expect(trace.locator('.kt-path button').first()).toContainText('Ledger')
  await trace.getByText('Allow paths through people').click()
  await expect(trace).toContainText('No connection found')
  await tab('Impact').click()
  await expect(trace).toContainText('Follows dependencies and blockers')
  await trace.locator('.kg-neighbor').first().click()
  await expect(trace).toContainText('Dependency path')
  await b('All dependents').click()
  await b('Close trace').click()
  await expect(page.getByLabel('Search knowledge')).toBeVisible()
  // An accepted source populates graph-only types alongside saved records.
  for (const [id, from, subject, verb, to, object] of [
    ['squad', 'team', 'Platform Team', 'maintains', 'repository', 'Billing Repo'],
    ['api', 'api', 'Billing API', 'is implemented in', 'repository', 'Billing Repo'],
    ['term', 'definition', 'Latency definition', 'defines', 'concept', 'Latency'],
  ]) {
    claims.push({
      app: 'slack',
      id,
      revision: 'opaque',
      title: 'Mention · billing · Ari',
      url: 'https://example.slack.com/archives/C123/p4567?thread_ts=10.001',
      subject,
      object,
      quote: subject + ' ' + verb + ' ' + object,
      observedAt: 1,
      approved: true,
      automatic: true,
      relation: 'custom',
      pattern: { from, verb, to },
      definition: { status: 'certified', description: verb, aliases: [], version: 1 },
    })
  }
  const base = claims.find((c) => c.id === 'api')
  claims.push({
    ...base,
    id: 'aka',
    pattern: { from: 'api', verb: 'is also known as', to: 'api' },
    object: 'PayEdge',
    canonicalObject: 'Billing API',
    definition: { ...base.definition, builtin: 'alsoKnownAs' },
    quote: 'Billing API is also known as PayEdge.',
  })
  for (const [object, validFrom, temporalStatus, validUntil] of [
    ['Operations', '2025-01-01', 'past', '2026-05-01'],
    ['Engineering', '2026-05-01', 'current', '2028-05-01'],
    ['Product', '2028-05-01', 'scheduled', undefined],
  ]) {
    claims.push({
      ...base,
      id: object,
      subject: 'Platform Team',
      object,
      validFrom,
      validUntil,
      temporalStatus,
      superseded: !!validUntil,
      observedAt: 1798300800,
      pattern: { from: 'team', verb: 'is part of', to: 'department' },
      definition: { ...base.definition, builtin: 'partOf', description: 'team is part of department' },
      quote: 'From ' + validFrom + ', Platform Team is part of ' + object + '.',
    })
  }
  version++
  await page.reload()
  await b('Filter domain, All domains').click()
  await page.getByRole('option', { name: 'Engineering' }).click()
  await tab('Explorer').click()
  await expect(page.locator('.kg-row')).toHaveCount(2)
  await page.locator('.kg-row').filter({ hasText: 'Billing API' }).click()
  await expect(page.locator('.kg-detail-body')).toContainText('Billing Repo')
  await expect(page.locator('.kg-detail-body')).toContainText('Also known as PayEdge')
  await tab('Review 1').click()
  await b('Timeline').click()
  await expect(page.locator('.kn-summary')).toHaveCount(3)
  const past = page.locator('.kn-summary').filter({ hasText: 'Operations' })
  await past.click()
  await expect(past).toContainText('replaced on 2026-05-01')
  await expect(page.locator('.kn-evidence:visible')).toContainText(
    'From 2025-01-01, Platform Team is part of Operations.',
  )
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.locator('.kn-review').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.CAPTURE)
      await page.screenshot({ path: process.env.CAPTURE + '/span-timeline-' + width + '.png' })
  }
  await b('Back to links').click()
  await tab('Ontology').click()
  await expect(page.locator('.ko-title')).toContainText('34 entity types · 37 relationships')
  for (const domain of ['Organization', 'Engineering', 'Knowledge', 'Communication']) {
    await page.getByLabel('Search ontology').fill(domain)
    await expect(page.locator('.ko article')).toHaveCount(domain === 'Engineering' ? 5 : 4)
  }
  await tab('Relationships').click()
  await page.getByLabel('Search ontology').fill('maintains')
  await page.locator('.ko article button').first().click()
  await expect(page.locator('.ko-samples')).toContainText('Platform Team → Billing Repo')
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.locator('.ko')).toBeVisible()
    assert.ok(await page.locator('.ko').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.CAPTURE)
      await page.screenshot({ path: process.env.CAPTURE + '/span-domains-' + width + '.png' })
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
