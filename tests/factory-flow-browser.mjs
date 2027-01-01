// Run after the production build. No requests reach a workspace or the Codex server.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'
import { sampleFactory, sampleSessions } from '../src/domains/factory/example.ts'

const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 5362, strictPort: false },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 } })
  const data = contributorExample()
  const board = sampleFactory(Date.now())
  const errors = []
  const subscriptions = new Set()
  let connected = true
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.stack)
  })
  page.setDefaultTimeout(5000)
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/agents'))
      return route.fulfill({ json: [{ id: 'codex', installed: true, connected, tools: true }] })
    if (path.endsWith('/agents/codex/models'))
      return route.fulfill({ json: [{ id: 'fixture', label: 'Fixture', default: true }] })
    if (path.endsWith('/agent-chats') && route.request().method() === 'GET')
      return route.fulfill({ json: [], headers: { ETag: '"1"' } })
    if (path.includes('/agent-chats/') && route.request().method() === 'PUT')
      return route.fulfill({ status: 204 })
    // Knowledge requests its read-only search index with POST. Use its local fallback.
    if (path === '/api/v1/workspaces/ic-example/search' && route.request().method() === 'POST') {
      return route.fulfill({ status: 503, json: {} })
    }
    if (route.request().method() !== 'GET' || path.includes('example/factory')) errors.push(path)
    if (path.endsWith('/events')) {
      const id = path.split('/').at(-2)
      subscriptions.add(id)
      const run = board.runs.find((row) => row.id === id)
      return route.fulfill({
        contentType: 'text/event-stream',
        body: 'data: ' + JSON.stringify(run ?? null) + '\n\n',
      })
    }
    await route.fulfill({
      json: path.endsWith('/factory') ? board : { revision: 1, data },
      headers: { ETag: '"1"' },
    })
  })
  const photo = async (name) => {
    if (process.env.SPAN_QA_DIR)
      await page.screenshot({ path: process.env.SPAN_QA_DIR + '/' + name + '.png' })
  }
  const open = async (query) => page.goto(server.resolvedUrls.local[0] + '?role=ic' + query + '#/factory')
  const dots = page.locator('.ds-radial-point[data-node]')
  const headings = page.locator('.ds-radial-hub-name')
  const ringLabels = page.locator('.sf-flow .ds-radial-names text')
  const list = page.getByRole('region', { name: 'Agent conversations' })
  const listRows = list.locator('[data-conversation]')
  const row = (id) => list.locator(`[data-conversation="${id}"]`)
  const listScroll = list.locator('.sf-list-scroll')
  const scrollTop = () => listScroll.evaluate((el) => el.scrollTop)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const ringStyles = async () => {
    await expect(dots.first()).toBeVisible()
    return page.locator('.ds-radial').evaluate((map) => {
      const bounds = map.getBoundingClientRect()
      const page = map.closest('.kg-page')
      const tools = page.querySelector('.kg-tools').getBoundingClientRect()
      const style = (selector) => getComputedStyle(map.querySelector(selector))
      const radii = Array.from(map.querySelectorAll('[data-node]'), (node) => {
        const { e, f } = new DOMMatrix(getComputedStyle(node).transform)
        return Math.round(Math.hypot(e, f))
      })
      return {
        left: bounds.left,
        right: bounds.right,
        topGap: bounds.top - tools.bottom,
        bottomGap: page.getBoundingClientRect().bottom - bounds.bottom,
        radius: [...new Set(radii)],
        arcWidth: style('.ds-radial-segment').strokeWidth,
        linkWidth: style('.ds-radial-links path').strokeWidth,
        linkOpacity: style('.ds-radial-links path').strokeOpacity,
        label: style('.ds-radial-hub-name').font,
        canvas: getComputedStyle(map).background,
      }
    })
  }
  const stageNames = ['Intake', 'Coding', 'Testing', 'Review', 'Delivery']
  const original = { ...board }
  board.runs = []
  board.repositories = []
  await open('')
  {
    await button('Agent settings').click()
    const dialog = page.getByRole('dialog', { name: 'Factory profiles' })
    const select = (name) => dialog.getByRole('button', { name })
    const option = (name) => page.getByRole('option', { name, exact: true })
    await expect(select(/Review model/)).toContainText('Claude Opus')
    await expect(select(/Review effort/)).toHaveCount(0)
    await select(/Review model/).click()
    await option('Fixture').click()
    await expect(select(/Review effort/)).toBeVisible()
    await select(/Review model/).click()
    await option('Claude Sonnet').click()
    await expect(select(/Coding model/)).toBeEnabled()
    await expect(select(/Testing effort/)).toBeEnabled()
    await expect(dialog).toContainText('GPT-6.3-Astra')
    await expect(dialog).toContainText('High')
    await expect(select(/Review model/)).toContainText('Sonnet')
    await select(/Review model/).click()
    await option('Reset model').click()
    await expect(select(/Review model/)).toContainText('Opus')
    await expect(select(/Save changes/)).toBeDisabled()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(select(/Review model/)).toBeVisible()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await select(/^Cancel$/).click()
    await page.setViewportSize({ width: 1512, height: 982 })
    assert.deepEqual(errors, [])
    console.log('PASS independent Review controls and stage model selectors')
  }
  const emptyRing = async () => {
    await expect(headings).toHaveText(stageNames)
    await expect(page.locator('.sf-map .ds-radial-segment:visible')).toHaveCount(5)
    await expect(dots).toHaveCount(0)
    await expect(page.locator('.sf-flow .ds-radial-links path')).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: /Register a local repository|Factory settings/ }),
    ).toHaveCount(0)
  }
  await emptyRing()
  const history = button('Chat history')
  await expect(button('Toggle sessions')).toHaveCount(0)
  await expect(list).toHaveCount(0)
  await history.click()
  await expect(list).toContainText('No conversations yet')
  await page.keyboard.press('Escape')
  await expect(history).toBeFocused()
  await expect(page.locator('.sf-empty')).toHaveCount(0)
  await expect(page.locator('.sf-map .ds-radial-names')).toHaveCSS('opacity', '1')
  await photo('factory-empty')
  await page.setViewportSize({ width: 390, height: 844 })
  await emptyRing()
  await photo('factory-empty-mobile')
  await page.setViewportSize({ width: 1512, height: 982 })
  board.repositories = original.repositories
  await open('')
  await button('Refresh').click()
  await expect(page.locator('.sf-empty')).toHaveCount(0)
  await emptyRing()
  // Keep Explorer reads separate from the unread persistence fixture below.
  board.runs = original.runs.map((run) => ({
    ...run,
    id: 'filter-' + run.id,
    created: Date.now() - 3 * 86400000,
  }))
  await button('Refresh').click()
  await expect(dots).toHaveCount(9)
  await expect(page.locator('.sf-empty')).toHaveCount(0)
  await button('Search filters').click()
  await page.getByText('All sessions', { exact: true }).click()
  await page.getByText('Last 24 hours', { exact: true }).click()
  await page.keyboard.press('Escape')
  await emptyRing()
  await button('Show all sessions').click()
  await expect(dots).toHaveCount(9)
  const search = page.getByRole('searchbox', { name: 'Search sessions' })
  await search.fill('trace slow')
  await expect(dots).toHaveCount(4)
  await expect(page.locator('.sf-flow .kg-map-status')).toBeHidden()
  await expect(ringLabels).toHaveText(stageNames)
  await search.fill('not-in-the-repository')
  await emptyRing()
  await button('Show all sessions').click()
  await button('Search filters').click()
  await page.getByText('All stages', { exact: true }).click()
  await page.getByRole('option', { name: 'Review', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(dots).toHaveCount(4)
  await page.setViewportSize({ width: 907, height: 854 })
  await tab('Explorer').click()
  await expect(page.locator('.kg-row')).toHaveCount(1)
  const team = page.getByRole('dialog', { name: 'Agent team' })
  await button('Agent team').press('Enter')
  await expect(team.getByRole('meter')).toHaveCount(1)
  await expect(team).toContainText('One agent needs you')
  const patchRow = team.getByRole('button', { name: 'Review patch for Trace slow searches' })
  await expect(patchRow).toBeFocused()
  await expect(team.getByText('Review patch', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(button('Agent team')).toBeFocused()
  const trace = page.getByRole('group', { name: 'Run stages' })
  await expect(trace).toBeInViewport()
  const sessionRow = page.locator('.sf-session-row')
  const sessionBounds = await sessionRow.boundingBox()
  assert.ok((await trace.boundingBox()).x >= sessionBounds.x + sessionBounds.width)
  const timeline = trace.getByRole('list', { name: 'Steps' })
  await expect(timeline.getByRole('button')).toHaveCount(4)
  await expect(trace.getByRole('button', { name: /^Delivery,/ })).toHaveCount(0)
  const workshop = trace.locator('svg.li-agent-shop')
  await expect(trace.locator('.ds-trace-head')).toHaveCount(0)
  await expect(trace.getByRole('status')).toContainText('Ready for review')
  const approvalGate = trace.locator('svg.li-agent-gate')
  await expect(approvalGate).toHaveAttribute('data-illos-gate', 'wait')
  await expect(trace).toContainText('Local only')
  await expect(trace.locator('dl')).toContainText('12 tests passed')
  await expect(trace.getByRole('button', { name: 'Review patch' })).toBeVisible()
  await expect(trace.getByRole('button', { name: /Approve|Allow/ })).toHaveCount(0)
  await timeline.getByRole('button', { name: 'Testing, Complete' }).press('Enter')
  await expect(approvalGate).toHaveCount(0)
  await expect(workshop).toHaveAttribute('data-illos-at', 'test')
  await expect(button('Open Testing')).toBeVisible()
  await photo('factory-run-history')
  await timeline.getByRole('button', { name: 'Testing, Complete' }).press('Enter')
  await expect(approvalGate).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(trace).toBeHidden()
  await button('Agent team').click()
  await expect(team).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await page.locator('.kg-row').click()
  await expect(trace).toBeInViewport()
  await expect(sessionRow).toBeHidden()
  await expect(approvalGate).toBeInViewport()
  await button('Sessions').click()
  await expect(page.locator('.kg-row')).toBeFocused()
  await page.setViewportSize({ width: 1512, height: 982 })
  const sessionButton = sessionRow.getByRole('button')
  await expect(sessionButton).toHaveCount(1)
  await sessionButton.press('Shift+F10')
  const openSession = page.getByRole('menuitem', { name: 'Open session' })
  await expect(openSession).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sessionButton).toBeFocused()
  await sessionButton.click({ button: 'right' })
  await openSession.click()
  await expect(tab('Graph')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.sf-flow [data-flat]')).toHaveCount(0)
  await button('Minimize chat').click()
  await expect(page.locator('[data-node="filter-example-482:3"]')).not.toHaveAttribute('aria-label', /Unread/)
  await tab('Explorer').click()
  await trace.getByRole('button', { name: 'Review patch' }).click()
  await expect(page.getByLabel('Git diff')).toContainText(board.runs[0].patch.trim())
  await button('Approve locally').click()
  const confirmBranch = page.getByRole('group', { name: 'Create local branch' })
  await expect(confirmBranch.locator('svg.li-agent-gate')).toHaveAttribute('data-illos-gate', 'wait')
  await expect(confirmBranch).toContainText('Nothing is pushed.')
  await page.keyboard.press('Escape')
  await expect(button('Approve locally')).toBeFocused()
  await button('Minimize chat').click()
  const graphTeam = page.getByRole('region', { name: 'Factory agents' })
  await expect(graphTeam).toBeInViewport()
  await expect(graphTeam.getByRole('meter')).toHaveCount(1)
  const reviewRow = graphTeam.getByRole('listitem').first()
  const reviewPoint = page.locator('[data-node="filter-example-482:3"]')
  await reviewRow.hover()
  await expect(reviewPoint).toHaveAttribute('data-highlighted-visit', 'true')
  await reviewPoint.hover()
  await expect(reviewRow).toHaveAttribute('data-highlighted', 'true')
  await expect(reviewRow.getByText('Review patch', { exact: true })).toHaveCount(0)
  await reviewRow.click({ position: { x: 12, y: 48 } })
  await expect(page.getByLabel('Git diff')).toContainText(board.runs[0].patch.trim())
  await button('Minimize chat').click()
  Object.assign(board, original)
  await page.goto(server.resolvedUrls.local[0] + '?role=ic&example#/knowledge')
  await page.waitForTimeout(500)
  const knowledge = await ringStyles()
  assert.equal(knowledge.linkWidth, '4px')
  assert.equal(knowledge.linkOpacity, '0.28')
  assert.ok(knowledge.topGap > 0)
  assert.equal(knowledge.topGap, knowledge.bottomGap)
  await open('&example')
  const visit = (id, stage) => page.locator(`[data-node="${id}:${stage}"]`)
  const signals = page.locator('[data-transfer][d]')
  const chords = page.locator('.ds-radial-links path')
  const moving = page.locator('[data-arriving]')
  await expect(headings).toHaveText(['Intake', 'Coding', 'Testing', 'Review', 'Delivery'])
  await expect(signals.nth(2)).toBeAttached()
  await button('Pause').click()
  await expect(graphTeam).toBeInViewport()
  const frozenLanes = () =>
    graphTeam.locator('canvas').evaluateAll((lanes) => lanes.map((lane) => lane.toDataURL()))
  const checkStillLanes = async () => {
    await expect(graphTeam.locator('canvas').first()).toHaveCSS('height', '17px')
    const frame = await frozenLanes()
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        ),
    )
    assert.ok(JSON.stringify(await frozenLanes()) === JSON.stringify(frame), 'Agent lanes stay still')
  }
  await checkStillLanes()
  const graphBounds = await page.locator('.sf-map').boundingBox()
  assert.ok((await graphTeam.boundingBox()).x >= graphBounds.x + graphBounds.width)
  await button('Agent team').click()
  await expect(graphTeam).toBeHidden()
  await page.waitForTimeout(150)
  assert.deepEqual(await ringStyles(), knowledge)
  const working = page.locator('.sf-flow .ds-radial-glow').first()
  await expect(working).toHaveCSS('animation-play-state', 'paused')
  const paths = () => signals.evaluateAll((paths) => paths.map((p) => p.getAttribute('d')))
  const frozen = await paths()
  assert.ok(frozen.length >= 2)
  await page.waitForTimeout(350)
  assert.deepEqual(await paths(), frozen)
  await expect(visit('SF-596', 0)).toBeVisible()
  await expect(visit('SF-596', 1)).toBeHidden()
  const codingPosition = () =>
    visit('example-482', 1).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e)
  const start = await codingPosition()
  const stroke = page.locator('[data-destination="SF-596:1"]')
  const drawn = await stroke.evaluate((p) => parseFloat(p.style.strokeDasharray))
  assert.ok(drawn > 0 && drawn < 1)
  const codingArc = page.locator('[data-progress="Coding"]')
  const progress = () => codingArc.evaluate((el) => parseFloat(getComputedStyle(el).strokeDasharray))
  const beforeArrival = await progress()
  assert.ok(beforeArrival > 0 && beforeArrival < 1)
  await expect(page.locator('.ds-radial-sector > path:not([data-progress])')).toHaveCount(0)
  // Record the transition in the page, even if the test process is busy when it starts.
  await codingArc.evaluate((arc) => {
    arc.addEventListener('transitionstart', (event) => {
      if (event.propertyName === 'stroke-dasharray') arc.dataset.growing = 'true'
    })
  })
  await photo('factory-writing')
  await button('Play').click()
  await expect(visit('SF-596', 1)).toBeVisible()
  await expect(visit('SF-596', 1).locator('.ds-radial-arrival')).toHaveAttribute('r', /^[0-9]/)
  await expect(visit('SF-596', 1)).toHaveAttribute('aria-label', /Unread/)
  await expect(visit('SF-596', 1).locator('.ds-radial-dot')).toHaveCSS('fill', 'rgb(109, 217, 225)')
  await expect.poll(progress, { intervals: [20, 40, 60] }).toBeGreaterThan(beforeArrival)
  await expect(codingArc).toHaveAttribute('data-growing', 'true')
  await page.waitForTimeout(3800)
  await button('Pause').click()
  await expect(visit('SF-596', 0)).toBeVisible()
  assert.notEqual(await codingPosition(), start)
  // Every visible dot must be between the ends of its colored arc, including
  // when a signal for the same stage is still in transit.
  const contained = await page.evaluate(() => {
    const arcs = [...document.querySelectorAll('[data-progress]')]
    return [...document.querySelectorAll('[data-track]')].every((dot) => {
      if (dot.style.visibility === 'hidden') return true
      const matrix = new DOMMatrix(getComputedStyle(dot).transform)
      const arc = arcs[Number(dot.dataset.node.split(':').at(-1))]
      const length = arc.getTotalLength(),
        point = arc.getPointAtLength(length / 2)
      const delta = Math.atan2(matrix.f, matrix.e) - Math.atan2(point.y, point.x)
      const angle = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)))
      const span = (parseFloat(getComputedStyle(arc).strokeDasharray) * length) / Math.hypot(point.x, point.y)
      return angle <= span / 2 + 0.001
    })
  })
  assert.ok(contained)
  assert.equal(await stroke.evaluate((p) => p.style.strokeDasharray), '')
  await photo('factory-signal-ring')
  await history.click()
  await expect(listRows).toHaveCount(20)
  await row('example-482:3').hover()
  await expect(page.locator('[data-on-track]')).toHaveCount(4)
  await expect(visit('example-482', 3)).toHaveAttribute('data-highlighted-visit', 'true')
  await photo('factory-list-trace')
  const localSearch = page.getByRole('searchbox', { name: 'Search conversations' })
  await localSearch.fill('trace slow')
  await expect(listRows).toHaveCount(4)
  await expect(visit('example-471', 4)).toBeVisible()
  await visit('example-482', 2).hover()
  await expect(row('example-482:2')).toHaveAttribute('data-active', 'true')
  await localSearch.press('Escape')
  await expect(listRows).toHaveCount(20)
  await button('Load more').scrollIntoViewIfNeeded()
  const previousTop = await scrollTop()
  await button('Load more').click()
  await expect(listRows).toHaveCount(40)
  await expect.poll(scrollTop).toBeGreaterThan(previousTop)
  await page.waitForTimeout(700)
  await photo('factory-more-sessions')
  await history.click()
  await expect(page.locator('.sf-history-popover')).toHaveCount(0)
  await history.click()
  await expect(listRows).toHaveCount(20)
  await button('Unread only').click()
  await expect(list.locator('[data-conversation]:not([data-unread])')).toHaveCount(0)
  await expect(listRows.first()).toBeVisible()
  await button('Unread only').click()
  await expect(listRows).toHaveCount(20)
  await history.click()
  await button('Focus Testing').hover()
  await expect(ringLabels).toHaveText(stageNames)
  await photo('factory-stage-hover')
  await visit('example-482', 2).hover()
  await expect(page.locator('[data-on-track]')).toHaveCount(4)
  await expect(page.locator('.sf-hint')).toContainText('Started')
  await expect(page.locator('.sf-flow .kg-map-status')).toHaveCount(0)
  await expect(ringLabels).toHaveText(stageNames)
  await photo('factory-dot-hover')
  await expect(page.locator('[data-node="example-482:3"]')).toHaveAttribute('data-attention', 'true')
  await expect(page.locator('.ds-radial-links [data-traced]')).toHaveCount(3)
  const chart = page.locator('.sf-flow [data-flat]')
  const canvas = page.locator('.sf-flow .ds-radial-canvas')
  const clickOutside = () => canvas.click({ position: { x: 20, y: 20 } })
  const view = () => canvas.getAttribute('viewBox')
  const geometry = async () => ({ bounds: await canvas.boundingBox(), view: await view() })
  const ring = await geometry()
  const coding = visit('SF-596', 1)
  const chat = page.locator('.cp-window')
  const details = chat.locator('.sf-detail')
  await expect(coding.locator('.ds-radial-unread')).toHaveCSS('fill', 'rgb(255, 255, 255)')
  await coding.click()
  await expect(chat).toContainText('Coding')
  await expect(list).toBeHidden()
  await expect(details).toHaveCount(0)
  await expect(chart).toHaveCount(0)
  await expect(page.locator('.sf-flow [data-center]')).toHaveCount(0)
  await expect(coding.locator('.ds-radial-unread')).toHaveCount(0)
  await expect(coding.locator('.ds-radial-dot')).toHaveCSS('fill', 'rgb(109, 217, 225)')
  await expect(visit('SF-596', 2)).toHaveAttribute('aria-label', /Unread/)
  await expect(coding).not.toHaveAttribute('aria-label', /Unread/)
  await page.waitForTimeout(450)
  assert.deepEqual(await geometry(), ring)
  await photo('factory-ring-chat')
  await visit('example-482', 3).click()
  await expect(button('Review patch')).toBeVisible()
  await expect(details).toHaveCount(0)
  await expect(chart).toHaveCount(0)
  assert.deepEqual(await geometry(), ring)
  await clickOutside()
  await expect(chat).toHaveCount(0)
  await history.click()
  await expect(list).toBeVisible()
  await localSearch.fill('Check empty project names')
  await expect(row('SF-596:1')).toBeVisible()
  await expect(row('SF-596:1')).not.toHaveAttribute('data-unread')
  await localSearch.press('Escape')
  assert.deepEqual(await geometry(), ring)
  await button('Agent').click()
  await expect(button('Review patch')).toBeVisible()
  await button('Agent').click()
  await expect(chat).toHaveCount(0)
  await tab('Free').click()
  await expect(tab('Free')).toHaveAttribute('aria-selected', 'true')
  await tab('Ring').click()
  await button('Fit map').click()
  const review = visit('example-482', 3)
  const dialog = page.locator('dialog[open]')
  await page.waitForTimeout(450)
  await button('Zoom in').click()
  await page.waitForTimeout(350)
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 42, box.y + box.height / 2 - 18, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  const before = await view()
  const zoomed = await geometry()
  await button('Agent').click()
  await expect(page.locator('.cp-window')).toBeVisible()
  assert.deepEqual(await geometry(), zoomed)
  await button('Minimize chat').click()
  await expect(page.locator('.cp-window')).toHaveCount(0)
  assert.deepEqual(await geometry(), zoomed)
  await review.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Open agent session' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Focus on node/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await review.click()
  await expect(button('Review patch')).toBeVisible()
  await expect(chart).toHaveCount(0)
  await expect(details).toHaveCount(0)
  await expect(review).toHaveAttribute('data-activity', 'approval')
  await expect(review).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(450)
  assert.deepEqual(await geometry(), zoomed)
  await button('Minimize chat').click()
  await review.dblclick({ delay: 90 })
  await expect(button('Review patch')).toBeVisible()
  await expect(chart).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  assert.equal(await view(), before)
  await button('Review patch').click()
  await expect(page.locator('pre')).toContainText('Slow search')
  await expect(details.getByRole('tablist')).toHaveCount(0)
  await button('Check output').click()
  await expect(page.getByText(/12 tests passed/)).toBeVisible()
  await button('Run history').click()
  await expect(page.getByText('Restricted coding session started')).toBeVisible()
  await button('Task knowledge').click()
  const briefing = page.getByRole('region', { name: 'Task knowledge' })
  await expect(briefing).toContainText('Keep search text out of logs')
  await expect(briefing).toContainText('T002 logs only elapsed time')
  await expect(briefing).toContainText('No use reported')
  await briefing.getByRole('button', { name: /Benchmark index lookup/ }).click()
  await expect(briefing).toContainText('T001 checks the 250 ms threshold')
  await expect(briefing.getByRole('link', { name: /Benchmark index lookup/ })).toHaveAttribute(
    'href',
    '#/factory?run=example-471',
  )
  await briefing.getByRole('button', { name: /Keep search text out of logs/ }).press('Enter')
  await page.waitForTimeout(450)
  await photo('factory-knowledge-use')
  await button('Review patch').click()
  await photo('factory-knowledge-preview')
  await button('Minimize chat').click()
  await expect(dialog).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await open('&example')
  await page.reload()
  await expect(dots).toHaveCount(45)
  await expect(button('Pause')).toHaveCount(0)
  await expect(page.locator('[data-transfer]')).toHaveCount(0)
  await expect(graphTeam).toBeInViewport({ ratio: 1 })
  const mobileMap = await page.locator('.sf-map').boundingBox()
  assert.ok((await graphTeam.boundingBox()).y >= mobileMap.y + mobileMap.height)
  await checkStillLanes()
  await photo('factory-signal-mobile')
  await history.click()
  await expect(list).toBeInViewport()
  await button('Today').click()
  await expect(button('Load more')).toHaveCount(0)
  await button('Today').click()
  await button('Load more').scrollIntoViewIfNeeded()
  await button('Load more').press('Enter')
  await expect(listRows).toHaveCount(40)
  await expect(listRows.nth(20)).toBeFocused()
  await expect(listRows.nth(20)).toBeInViewport()
  await button('Load more').click()
  await expect(listRows).toHaveCount(45)
  await expect(button('Load more')).toHaveCount(0)
  await expect(working).toHaveCSS('animation-name', 'none')
  await expect(page.locator('.sf-flow .ds-radial-alert-pulse')).toHaveCount(0)
  await localSearch.fill('trace slow')
  await row('example-482:0').click()
  await button('View changes').click()
  await expect(page.getByRole('tab', { name: 'Spec', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(details.locator('.sf-spec')).toContainText('FR-001')
  await photo('intake-spec')
  await button('Minimize chat').click()
  await visit('example-482', 2).click()
  await expect(chart).toHaveCount(0)
  await expect(details).toHaveCount(0)
  await expect(button('View checks')).toHaveCount(0)
  await expect(button('View knowledge')).toHaveCount(0)
  const testRow = chat.getByRole('button', { name: /test output · 12 tests passed/ })
  const testReply = chat.locator('.ar-reply').filter({ has: page.locator('.sf-test-results') })
  await expect(testReply.locator('.ar-markdown')).toContainText('All 12 tests passed.')
  await expect(testReply.locator('.ar-markdown')).toContainText('250 ms and 251 ms')
  await expect(testReply.locator('.sf-test-results + .ar-tools')).toHaveCount(1)
  await expect(testRow).toHaveText('12 tests passed')
  await expect(testRow).toHaveAttribute('aria-expanded', 'false')
  await expect(chat).not.toContainText('node --test')
  await photo('factory-tests-collapsed')
  await testRow.click()
  await expect(testRow).toHaveAttribute('aria-expanded', 'true')
  await expect(chat.locator('.sf-test-output')).toContainText('$ node --test')
  await expect(chat.locator('.sf-test-output')).toContainText('12 tests passed')
  await photo('factory-tests-expanded')
  await testRow.press('Enter')
  await expect(chat.locator('.sf-test-output')).toHaveCount(0)
  await search.click()
  await expect(chat).toHaveCount(0)
  await expect(search).toBeFocused()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1360, height: 900 })
  await open('')
  await expect(dots).toHaveCount(9)
  const active = page.getByRole('group', { name: 'Active runs' })
  const intake = page.locator('.sf-canvas > .vx-tabs').getByRole('button', { name: 'New task', exact: true })
  await expect(active).toHaveCount(0)
  await expect(button('New run')).toHaveCount(0)
  await expect(intake).toHaveText('New task')
  await expect(page.locator('.sf-canvas > .vx-tabs')).toContainText('New task')
  await expect(headings).toHaveText(['Intake', 'Coding', 'Testing', 'Review', 'Delivery'])
  await expect(moving).toHaveCount(0)
  await expect(chords).toHaveCount(7)
  await expect(button('Pause')).toHaveCount(0)
  await page.waitForTimeout(400)
  await photo('factory-knowledge-personal')
  const id = board.runs[0].id
  await expect(page.locator('.sf-flow .ds-radial-unread')).toHaveCount(9)
  const approval = visit(id, 3).locator('.ds-radial-alert-pulse')
  await expect(approval).toHaveCSS('animation-name', 'radial-alert-pulse')
  await expect(visit('example-471', 4).locator('.ds-radial-dot')).toHaveCSS(
    'fill',
    await page.locator('[data-progress="Delivery"]').evaluate((arc) => getComputedStyle(arc).stroke),
  )
  await expect(visit('example-471', 4)).not.toHaveAttribute('data-activity')
  await history.click()
  await expect(listRows).toHaveCount(2)
  await row(id + ':3').click()
  await expect(chat).toContainText(board.runs[0].specKit.request.description)
  await expect(visit(id, 2).locator('.ds-radial-unread')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(visit(id, 2)).not.toHaveAttribute('aria-label', /Unread/)
  await expect(visit(id, 3)).not.toHaveAttribute('aria-label', /Unread/)
  await expect(visit(id, 2).locator('.ds-radial-unread')).toHaveCount(0)
  await expect(page.locator('.sf-flow .ds-radial-unread')).toHaveCount(5)
  board.runs[0].stage = 'approved'
  await button('Refresh').click()
  await expect(signals).toHaveCount(1)
  await expect(visit(id, 3)).toBeVisible()
  await expect(visit(id, 4)).toBeHidden()
  await button('Refresh').click()
  await expect(visit(id, 4)).toBeVisible()
  await history.click()
  await expect(row(id + ':4')).toHaveAttribute('data-unread', 'true')
  await expect(listRows).toHaveCount(2)
  await expect(signals).toHaveCount(0)
  await expect(chords).toHaveCount(8)
  await button('Refresh').click()
  await expect(moving).toHaveCount(0)
  const run = { ...board.runs[0], id: 'rush', created: Date.now(), stage: 'preparing' }
  board.runs.unshift(run)
  await button('Refresh').click()
  await expect(visit('rush', 0)).toBeVisible()
  await expect(active).toContainText('1/4 running')
  await expect(working).toHaveCSS('animation-name', 'radial-glow')
  run.stage = 'coding'
  await button('Refresh').click()
  await expect(signals).toHaveCount(1)
  run.stage = 'review'
  await button('Refresh').click()
  await expect(visit('rush', 2)).toBeVisible()
  await expect(visit('rush', 3)).toBeVisible()
  await expect(active).toHaveCount(0)
  await expect(page.locator('[data-track="rush"]:visible')).toHaveCount(4)
  await expect(signals).toHaveCount(0)
  run.stage = 'discarded'
  await button('Refresh').click()
  await expect(dots).toHaveCount(10)
  await expect(chords).toHaveCount(8)
  // Factory starts as an ordinary chat. Mentions do not start a run.
  board.repositories = []
  board.available = ['demo/search']
  const samples = sampleFactory(Date.now())
  board.runs = sampleSessions(samples.runs, 14000)
    .filter((r) => ['review', 'approved'].includes(r.stage))
    .slice(0, 12)
  data.items.push({
    ...data.items.find((row) => row.id === 'trace'),
    id: 'export-csv',
    kind: 'issue',
    status: 'Backlog',
    title: 'Export search results as CSV',
  })
  await page.reload()
  await expect(canvas).toBeVisible()
  // Measure after the map's entrance animation has settled.
  await expect(page.locator('.sf-flow .ds-radial')).toHaveCSS('opacity', '1')
  const overview = await geometry()
  await intake.click()
  await expect(chat.locator('.cp-head')).toHaveText('New chat')
  await expect(chat.getByRole('group', { name: 'Span Agent' })).toBeVisible()
  await expect(chat.locator('.cp-thread')).not.toHaveAttribute('data-conversation')
  await expect(button('Start intake')).toHaveCount(0)
  await expect(button('Choose manually')).toHaveCount(0)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  const menu = page.getByRole('listbox', { name: 'Mention a ticket or repository' })
  await composer.focus()
  await page.keyboard.insertText('Can we implement @')
  await expect(menu).toContainText('Tickets')
  await expect(menu).toContainText('Repositories')
  await photo('factory-mention-search')
  await page.keyboard.insertText('export csv')
  await expect(menu.getByRole('option')).toContainText('Export search results as CSV')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('in @demo/')
  await menu.getByRole('option').filter({ hasText: 'demo/search' }).click()
  const pills = composer.locator('.cp-reference')
  await expect(pills).toHaveText(['export-csv', 'demo/search'])
  await expect(chat.getByRole('button', { name: /Agent team/ })).toHaveCount(0)
  await button('Minimize chat').click()
  await graphTeam.getByRole('button', { name: 'Review patch for Trace slow searches' }).press('Enter')
  await expect(page.getByLabel('Git diff')).toContainText(samples.runs[0].patch.trim())
  await expect(pills).toHaveCount(0)
  await button('Minimize chat').click()
  await history.click()
  await button('New chat').click()
  await expect(chat.locator('.cp-head')).toHaveText('New chat')
  await expect(chat.getByRole('group', { name: 'Span Agent' })).toBeVisible()
  await expect(chat.locator('.cp-thread')).not.toHaveAttribute('data-conversation')
  await expect(pills).toHaveText(['export-csv', 'demo/search'])
  await pills.first().click()
  const preview = page.locator('.cp-reference-preview')
  await expect(preview).toContainText('Export search results as CSV')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(page.locator('.sf-flow')).toBeVisible()
  assert.deepEqual(await geometry(), overview)
  await photo('factory-agent-on-ring')
  await search.click()
  await expect(chat).toHaveCount(0)
  await expect(search).toBeFocused()
  await button('Agent').click()
  await expect(pills).toHaveText(['export-csv', 'demo/search'])
  await pills.last().click()
  await expect(preview.getByRole('link')).toHaveAttribute('href', 'https://github.com/demo/search')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await page.keyboard.press('Backspace')
  await expect(pills).toHaveText(['export-csv'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(pills).toHaveText(['export-csv', 'demo/search'])
  await button('Close chat').click()

  // GET-only active-run preview: switching follows the selected id, not the first stream.
  connected = false
  const alpha = '3925c253-e44a-4cc6-a679-c246402a03e3'
  const beta = 'bf7b1f21-3c05-4edc-a332-6e9df279fc09'
  board.repositories = samples.repositories
  board.available = []
  board.runLimit = 2
  board.queue = [
    { id: 'q1', title: 'Update dashboard', task: 'dashboard', path: samples.repositories[0], check: 'node' },
    { id: 'q2', title: 'Verify metrics', task: 'metrics', path: samples.repositories[0], check: 'patch' },
  ]
  board.runs = [alpha, beta].map((id, i) => ({
    ...samples.runs[i],
    id,
    title: i ? 'Check runbook' : 'Prepare deployment',
    stage: 'coding',
    specKit: undefined,
    patch: '',
    branch: '',
    turns: [
      {
        role: 'coding',
        threadId: id,
        attempt: 0,
        started: Date.now(),
        elapsedMs: null,
        input: '',
        output: '',
        activity: [],
        preview: i ? 'Reading the runbook' : 'Preparing the release',
      },
    ],
  }))
  const launch = button('Run existing task')
  const follow = (name) => active.getByRole('button', { name })
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(() => localStorage.setItem('span.theme.v1', 'light'))
    subscriptions.clear()
    await page.reload()
    await expect(active).toContainText('2/2 running')
    await expect(active).toContainText('2 waiting')
    await expect(intake).toBeInViewport()
    const tabs = await page.getByRole('tablist', { name: 'Factory view' }).boundingBox()
    const action = await intake.boundingBox()
    assert.ok(action.x >= tabs.x + tabs.width && Math.abs(action.y - tabs.y) < 6)
    await expect(launch).toBeEnabled()
    await expect(active.getByRole('button', { name: /Parallel run limit|^Limit:/ })).toHaveCount(0)
    const queue = active.getByRole('list', { name: 'Waiting runs' })
    await expect(queue.getByRole('listitem')).toContainText(['Update dashboard', 'Verify metrics'])
    await expect(button('Cancel waiting task Update dashboard')).toBeEnabled()
    await expect.poll(() => subscriptions.has(alpha) && subscriptions.has(beta)).toBe(true)
    assert.equal(subscriptions.has('q1') || subscriptions.has('q2'), false)
    await follow(/Prepare deployment/).press('Enter')
    await expect(chat).toContainText('Preparing the release')
    await expect(chat.locator('.cp-editor')).toHaveCSS('background-color', 'rgb(238, 240, 244)')
    await expect(chat.getByRole('link', { name: 'Connect agent' })).toHaveCount(0)
    await expect(chat).not.toContainText(/Waiting for Codex|Connecting to Codex|Questions only/)
    await expect(chat.locator('.cp-composer-prompt')).toBeEmpty()
    await expect(chat.getByRole('button', { name: 'Run history' })).toBeInViewport()
    await expect(button('Stop run')).toBeVisible()
    await expect(button('Send message')).toHaveCount(0)
    await composer.fill('Keep this draft')
    await expect(button('Send message')).toBeDisabled()
    const teamToggle = chat.getByRole('button', { name: '2 agents', exact: true })
    await teamToggle.click()
    await chat.getByRole('button', { name: /Open chat · Coding · Check runbook/ }).click()
    await expect(chat.getByRole('log').first()).toContainText('Reading the runbook')
    await expect(chat.getByRole('log').first()).not.toContainText('Preparing the release')
    await expect(composer).toBeEmpty()
    await composer.fill('Runbook draft')
    await chat.getByRole('button', { name: /Open chat · Coding · Prepare deployment/ }).click()
    await expect(composer).toBeEmpty()
    await chat.getByRole('button', { name: /Open chat · Coding · Check runbook.*Draft/ }).click()
    await expect(composer).toHaveText('Runbook draft')
    await composer.fill('')
    await chat.getByRole('button', { name: 'Team chat', exact: true }).click()
    await expect(composer).toHaveText('Keep this draft')
    await teamToggle.click()
    await composer.fill('')
    await button('Minimize chat').click()
    await follow(/Check runbook/).click()
    await expect(chat).toContainText('Reading the runbook')
    await expect(chat).not.toContainText('Preparing the release')
    await expect(follow(/Check runbook/)).toHaveAttribute('aria-pressed', 'true')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await button('Close chat').click()
  }
  await page.evaluate(() => localStorage.setItem('span.theme.v1', 'dark'))
  await page.reload()
  await expect(launch).toBeEnabled()
  await expect(active).toContainText('Update dashboard')
  await follow(/Check runbook/).click()
  await expect(chat.locator('.cp-editor')).toHaveCSS('background-color', 'rgb(40, 40, 40)')
  await button('Close chat').click()
  board.runs[0].stage = 'cancelled'
  board.runs[0].turns[0].elapsedMs = 20
  board.queue = []
  board.version++
  await button('Refresh').click()
  await expect(active).toContainText('1/2 running')
  await expect(launch).toBeEnabled()
  await launch.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Run existing task' })).toContainText('Choose an open task')
  await page.keyboard.press('Escape')
  await expect(launch).toBeFocused()
  // All ten remain selectable, but only two hold HTTP connections. Confirm
  // progress on a non-streamed run arrives without clicking Refresh.
  board.runLimit = 10
  board.runs = Array.from({ length: 10 }, (_, i) => ({
    ...board.runs[1],
    id: crypto.randomUUID(),
    task: 'load-' + i,
    title: 'Load task ' + i,
  }))
  board.version++
  subscriptions.clear()
  await page.reload()
  await expect(active).toContainText('10/10 running')
  await expect.poll(() => board.runs.slice(0, 2).every((r) => subscriptions.has(r.id))).toBe(true)
  assert.equal(board.runs.filter((r) => subscriptions.has(r.id)).length, 2)
  await follow(/Load task 9/).click()
  await expect.poll(() => subscriptions.has(board.runs[9].id)).toBe(true)
  await button('Close chat').click()
  board.runs[6].title = 'Updated by polling'
  board.version++
  await expect(active).toContainText('Updated by polling')
  // Check the workspace composer with both active and completed runs.
  board.runs = [board.runs[0], { ...samples.runs[1], id: beta }]
  board.version++
  connected = true
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.clock.install()
  await page.reload()
  await expect(active).toContainText('Load task 0')
  await button('Agent').click()
  const composerTeam = chat.locator('.cp-team')
  const toggle = composerTeam.getByRole('button', { name: '2 agents', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await button('Open full page').click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  for (const [state, label] of [
    ['working', 'Running'],
    ['done', 'Done'],
  ]) {
    const status = composerTeam.locator(`.ds-team-row small[data-status="${state}"]`)
    await expect(status).toHaveText(label)
    await expect(status).toBeInViewport()
    const summary = toggle.locator(`span[data-status="${state}"]`)
    await expect(status).toHaveCSS('color', await summary.evaluate((el) => getComputedStyle(el).color))
  }
  await photo('factory-team-composer')
  await toggle.click()
  await button('Restore panel').click()
  await button('Open full page').click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  // Board refreshes change priority in the summary while the same lanes animate in place.
  await toggle.click()
  const planning = {
    ...samples.runs[0],
    id: alpha,
    stage: 'planning',
    created: Date.now(),
    specKit: undefined,
  }
  const checking = {
    ...planning,
    id: crypto.randomUUID(),
    title: 'Check retries',
    stage: 'checking',
    created: planning.created + 1,
  }
  board.runs.push(planning, checking)
  const refreshTeam = async () => {
    board.version++
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  await refreshTeam()
  const explorer = page.locator('.sf-explorer .kg-explorer')
  for (const surface of [composerTeam, graphTeam, explorer]) {
    if (surface === explorer) await tab('Explorer').click()
    const rows = surface === explorer ? sessionRow : surface.locator('li')
    await expect(rows).toHaveCount(4)
    await expect(rows.first().locator('canvas')).toHaveCSS('height', '17px')
    const names = surface === explorer ? [planning.title, checking.title] : ['Intake', 'Testing']
    const lanes = names.map((name) => rows.filter({ hasText: name }).locator('canvas'))
    const zoneShares = () =>
      Promise.all(
        lanes.map((lane) =>
          lane.evaluate((canvas) => {
            const { width } = canvas
            const { data } = canvas.getContext('2d').getImageData(0, 1, width, 1)
            for (let x = 0; x < width; x++) {
              if (data[x * 4 + 3] && data[x * 4] > data[x * 4 + 1]) return 1 - x / width
            }
            return 0
          }),
        ),
      )
    await expect.poll(zoneShares).toEqual([0, 0])
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 500))
    for (const blocked of [true, false]) {
      planning.stage = blocked ? 'specReview' : 'planning'
      Object.assign(
        checking,
        blocked
          ? { stage: 'failed', stoppedAt: 'checking', error: 'The upload timed out.' }
          : { stage: 'checking', stoppedAt: undefined, error: '' },
      )
      await refreshTeam()
      await expect(lanes[0]).toHaveAttribute('data-activity', blocked ? 'waiting' : 'working')
      await expect(lanes[1]).toHaveAttribute('data-activity', blocked ? 'error' : 'working')
      if (surface === composerTeam)
        await expect(composerTeam).toContainText(blocked ? '1 needs you' : '3 running')
      if (surface === explorer) {
        await expect(rows.first().locator('.kg-row')).toHaveAttribute('aria-pressed', 'true')
        await expect(rows.locator('canvas[data-activity=done]')).toHaveCount(1)
      } else
        await expect(rows.locator('.ds-team-row b')).toHaveText(['Coding', 'Intake', 'Testing', 'Delivery'])
      await page.clock.runFor(230)
      for (const share of await zoneShares()) {
        expect(share).toBeGreaterThan(0.03)
        expect(share).toBeLessThan(0.22)
      }
      await page.clock.runFor(300)
      for (const share of await zoneShares()) expect(share).toBeCloseTo(blocked ? 0.25 : 0, 1)
    }
    await page.clock.resume()
    if (surface === composerTeam) await button('Close chat').click()
  }
  await open('&example')
  await button('Agent').click()
  await expect(button('Start intake')).toHaveCount(0)
  await expect(button('Choose manually')).toHaveCount(0)
  await expect(button('Discover context')).toHaveCount(0)
  assert.deepEqual(errors, [])
  console.log('Factory flow OK')
} finally {
  await browser.close()
  await server.close()
}
