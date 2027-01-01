import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'
import {
  exampleMap,
  exampleDiscovery,
  exampleModule,
  exampleRelationships,
} from '../src/domains/workspace/code/exampleArchitecture.ts'
import { demoCode } from '../src/domains/workspace/code/sample.ts'

const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_CODE_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 5378 },
})
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 880 },
      reducedMotion: width === 390 ? 'reduce' : 'no-preference',
    })
    const errors = []
    let reads = 0
    let answered = 0
    const discoveries = []
    const scans = []
    let delay = false
    let state = { version: 0, saved: null }
    let invalid = false
    let commit = demoCode.commit.padEnd(40, '0')
    const id = 'b'.repeat(24)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (!req.url().startsWith(origin)) return route.abort()
      if (!url.pathname.startsWith('/api/')) return route.continue()
      if (url.pathname.endsWith('/personal/integrations/repositories/' + id + '/code/architecture')) {
        if (req.method() === 'PUT') {
          const body = req.postDataJSON()
          if (
            body.version !== state.version ||
            req.headers()['if-match'] !== JSON.stringify(String(state.version))
          )
            errors.push('unversioned save')
          state = { version: state.version + 1, saved: { graph: body.graph, anchors: {}, fingerprints: {} } }
        }
        return route.fulfill({ json: state, headers: { ETag: JSON.stringify(String(state.version)) } })
      }
      if (url.pathname.endsWith('/personal/answers')) {
        const body = req.postDataJSON()
        const discover = body.context?.task === 'discover'
        const scan = ['module-models', 'cross-module-relationships'].includes(body.context?.task)
        if (scan) scans.push(body.context)
        if (JSON.stringify(body).includes('local-only')) errors.push('agent received local source')
        if (discover) {
          discoveries.push(body.context)
          if (
            !body.context.symbols.length ||
            body.context.symbols.length >= 24 ||
            JSON.stringify(body.context).length > 11400
          )
            errors.push('discovery was not scoped')
        }
        if (
          body.spanMcp ||
          body.toolFiles ||
          !body.agent ||
          !body.context ||
          body.context.page !== 'Code intelligence' ||
          (!discover && !scan && !body.context.nodes && body.context.symbols?.length !== 26) ||
          JSON.stringify(body).includes('@orders')
        )
          errors.push('unexpected agent context')
        const output = scan
          ? body.context.task === 'module-models'
            ? exampleModule(state.saved.graph, new Set(body.context.symbols.map((s) => s[0])))
            : exampleRelationships(state.saved.graph)
          : discover
            ? invalid
              ? '{"nodes":[],"links":[{"from":1,"to":99}]}'
              : exampleDiscovery(
                  state.saved.graph,
                  body.context.focus,
                  new Set(body.context.symbols.map((s) => s[0])),
                  body.context.focusSymbol,
                )
            : body.context.nodes
              ? JSON.stringify({ answer: 'Checkout requests a charge.', nodes: [0, 2] })
              : invalid
                ? '{"nodes":[],"links":[]}'
                : exampleMap()
        if (discover && delay)
          return new Promise((resolve) => setTimeout(resolve, 950)).then(() =>
            route.fulfill({
              contentType: 'application/x-ndjson',
              body: JSON.stringify({ text: output }) + '\n{"done":true}\n',
            }),
          )
        answered++
        return route.fulfill({
          contentType: 'application/x-ndjson',
          body: [{ text: output.slice(0, 20) }, { text: output.slice(20) }, { done: true }]
            .map((row) => JSON.stringify(row) + '\n')
            .join(''),
        })
      }
      if (req.method() !== 'GET') errors.push(req.method() + ' ' + url.pathname)
      if (url.pathname.endsWith('/repositories/graph') && url.pathname.includes('/personal/'))
        return route.fulfill({
          json: {
            repositories: [
              { id, name: 'demo', github: null, sessions: [] },
              { id: 'c'.repeat(24), name: 'second', github: null, sessions: [] },
            ],
          },
        })
      if (url.pathname.includes('/code/') && url.pathname.includes('/symbols/')) {
        if (
          !url.pathname.endsWith(
            '/personal/integrations/repositories/' + id + '/code/' + commit + '/symbols/5',
          )
        )
          errors.push('unexpected source request')
        return route.fulfill({
          json: {
            commit,
            symbol: 5,
            firstLine: 8,
            code: 'export function getTotal() { return promo() } // local-only promo()',
            sites: [
              { start: 36, end: 41, target: 6 },
              { start: 55, end: 60, target: 8 },
            ],
          },
        })
      }
      if (url.pathname.endsWith('/code')) {
        if (!url.pathname.endsWith('/personal/integrations/repositories/' + id + '/code'))
          errors.push(url.pathname)
        return reads++ === 0
          ? route.fulfill({ status: 202 })
          : route.fulfill({ json: { ...demoCode, commit } })
      }
      if (/^\/api\/v1\/workspaces\/[^/]+$/.test(url.pathname))
        return route.fulfill({
          json: {
            revision: 1,
            data: url.pathname.includes('ic-example') ? contributorExample() : exampleData(),
          },
          headers: { ETag: '"1"' },
        })
      return route.fulfill({ json: [] })
    })
    const main = page.locator('main')
    const byName = (role, name) => main.getByRole(role, { name, exact: true })
    const tab = (name) => byName('tab', name).click()
    const fit = async () =>
      assert.ok(
        await page.locator('main > .scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        'page overflow ' + page.url(),
      )
    const shot = async (name) => {
      if (!process.env.SPAN_CODE_SCREENSHOTS) return
      if (width === 1366) await page.waitForTimeout(450)
      await page.screenshot({ path: '/tmp/span-code-' + name + width + '.png', animations: 'disabled' })
    }
    const url = origin + '?example&role=em#/extensions'
    await page.goto(url)
    await expect(byName('region', 'Infrastructure')).toBeVisible()
    await shot('catalog')
    await fit()
    await byName('searchbox', 'Search extensions').fill('owners')
    await expect(byName('region', 'Software factory')).toHaveCount(0)
    await byName('button', 'Install Code intelligence').click()
    await page.reload()
    await tab('Installed')
    await expect(byName('region', 'Code intelligence')).toBeVisible()
    await tab('Updates')
    await expect(main).toContainText('Rust dependencies')
    await tab('Discover')
    await byName('region', 'Code intelligence').getByRole('link', { name: 'Open' }).click()
    const point = (name) => main.locator('[data-node]').and(byName('button', name))
    await expect(byName('heading', 'Orders')).toBeVisible()
    await expect(main.locator('[data-node]')).toHaveCount(6)
    await expect(main.locator('.ds-radial-canvas')).not.toContainText('src/')
    await expect(byName('tab', 'Files')).toHaveCount(0)
    await expect(byName('region', 'Depends on')).toContainText('Payments')
    await shot('modules')
    await byName('button', 'Understand repository').click()
    await expect(point('Place order')).toBeVisible()
    await expect(main.locator('[data-node]')).toHaveCount(8)
    await expect(main.locator('.ds-radial-canvas')).not.toContainText('src/')
    await expect(byName('region', 'Implementation evidence')).toContainText('submitOrder')
    await fit()
    await shot('architecture')
    const trail = byName('navigation', 'Graph path')
    const graph = main.locator('.ds-radial')
    await point('Place order').click()
    await expect(graph).toHaveAttribute('data-detail-depth', '1')
    await expect(point('submitOrder')).toBeVisible()
    await expect(point('Payment gateway')).toHaveCount(0)
    await expect(trail).toContainText('Place order')
    const sankey = byName('tab', 'Sankey')
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(graph.locator('.ds-flow-headings')).toContainText('IncomingFocusOutgoing')
    await expect(point('Retry order')).toHaveAttribute('data-stage', '0')
    await expect(point('Place order')).toHaveAttribute('data-stage', '1')
    await expect(point('Payments')).toHaveAttribute('data-stage', '2')
    await expect(point('submitOrder')).toHaveAttribute('data-stage', '2')
    await expect(point('submitOrder')).toHaveAttribute('data-kind', 'Function')
    await expect(point('Place order')).toHaveAttribute('data-kind', 'Workflow')
    await expect(point('Order records')).toHaveAttribute('data-kind', 'Data')
    await expect(graph.locator('[data-lane]')).toHaveCount(8)
    await shot('sankey')
    await tab('Ring')
    await expect(main.getByRole('button', { name: 'Focus Payments', exact: true }).locator('text')).toHaveCSS(
      'opacity',
      '1',
    )
    await fit()
    await shot('entity')
    await tab('Sankey')
    await point('submitOrder').press('Enter')
    await expect(graph).toHaveAttribute('data-detail-depth', '2')
    await expect(byName('heading', 'submitOrder')).toBeVisible()
    const inspector = byName('region', 'Code inspector')
    const call = (name) =>
      inspector.getByRole('button', { name: 'Focus ' + name + ' in Sankey', exact: true })
    await expect(byName('tab', 'Source')).toHaveAttribute('aria-selected', 'true')
    await expect(inspector.locator('pre')).toContainText('export async function submitOrder')
    await expect(inspector.locator('.ar-code-gutter span').first()).toHaveText('42')
    const fits = await inspector.locator('.ar-code-scroll').evaluate((el) => {
      const numbers = el.querySelectorAll('.ar-code-gutter > span')
      const lines = el.querySelectorAll('code > span')
      return (
        el.scrollWidth <= el.clientWidth &&
        lines.length === numbers.length &&
        Array.from(lines).every(
          (line, i) => line.getBoundingClientRect().top === numbers[i].getBoundingClientRect().top,
        )
      )
    })
    expect(fits).toBe(true)
    await expect(inspector).not.toContainText('Unlisted')
    await tab('Connections')
    await expect(byName('region', 'Called by')).toBeVisible()
    await tab('Source')
    await expect(inspector.locator('pre button')).toHaveCount(5)
    await expect(call('chargeCard')).toHaveText('chargeCard')
    await expect(graph.locator('.ds-flow-headings')).toContainText('Called byFocusCalls')
    await expect(point('checkoutTest')).toHaveAttribute('data-kind', 'Test')
    const camera = graph.locator('.ds-radial-canvas')
    // Let the previous click finish its fit animation before measuring hover.
    await expect
      .poll(() =>
        camera.evaluate((svg) => {
          const { width, height } = svg.viewBox.baseVal
          return Math.min(width, height)
        }),
      )
      .toBe(760)
    const viewBox = await camera.getAttribute('viewBox')
    await call('chargeCard').hover()
    await expect(point('chargeCard')).toHaveAttribute('data-edge-endpoint', '')
    await expect(point('submitOrder')).toHaveAttribute('data-edge-endpoint', '')
    await expect(graph.locator('[data-preview] path')).toHaveCount(1)
    await page.mouse.move(0, 0)
    await expect(graph.locator('[data-edge-endpoint]')).toHaveCount(0)
    await point('chargeCard').hover()
    await expect(call('chargeCard')).toHaveAttribute('data-highlighted', '')
    await expect(inspector.locator('.ar-code-match')).toHaveText('chargeCard · L45')
    await point('checkoutTest').hover()
    await expect(inspector.locator('.ar-code-match')).toHaveText('Called by checkoutTest · L42')
    await expect(inspector.locator('[data-line="42"]')).toHaveAttribute('data-highlighted', '')
    await expect(inspector.locator('button[data-highlighted]')).toHaveCount(0)
    await page.mouse.move(0, 0)
    await expect(inspector.locator('[data-highlighted]')).toHaveCount(0)
    await expect(camera).toHaveAttribute('viewBox', viewBox)
    await expect(graph).toHaveAttribute('data-detail-depth', '2')
    await expect(point('submitOrder')).toHaveAttribute('aria-pressed', 'true')
    await call('validateCart').focus()
    await page.keyboard.press('Tab')
    await expect(point('getTotal')).toHaveAttribute('data-edge-endpoint', '')
    await call('getTotal').blur()
    await expect(graph.locator('[data-edge-endpoint]')).toHaveCount(0)
    await tab('Ring')
    await call('chargeCard').click()
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(point('chargeCard')).toHaveAttribute('aria-pressed', 'true')
    await expect(graph).toHaveAttribute('data-detail-depth', '3')
    await expect(point('getToken')).toBeVisible()
    await expect(point('validateCart')).toHaveCount(0)
    await expect(byName('heading', 'chargeCard')).toBeVisible()
    await expect(inspector.locator('pre')).toContainText('export async function chargeCard')
    await expect(inspector.locator('pre')).not.toContainText('submitOrder')
    await fit()
    await shot('calls')
    const canvas = main.locator('.ds-radial-canvas')
    const size = async () => Number((await canvas.getAttribute('viewBox')).split(' ')[2])
    await expect
      .poll(async () =>
        Math.abs(
          (await size()) -
            (await canvas.evaluate((el) => Math.max(760, (760 * el.clientWidth) / el.clientHeight))),
        ),
      )
      .toBeLessThan(1)
    const startSize = await size()
    await point('chargeCard').click()
    await expect.poll(size).toBeLessThan(startSize * 0.8)
    await point('chargeCard').click()
    await expect.poll(size).toBeLessThan(startSize * 0.65)
    await byName('button', 'Zoom out').click()
    await expect.poll(size).toBeGreaterThan(startSize * 0.71)
    await byName('button', 'Zoom out').click()
    await expect.poll(size).toBeGreaterThan(startSize * 0.85)
    await call('getToken').press('Enter')
    await expect(graph).toHaveAttribute('data-detail-depth', '4')
    await expect(byName('heading', 'getToken')).toBeVisible()
    await expect(graph.locator('.ds-flow-headings')).toContainText('Called byFocus')
    await byName('button', 'Back to previous node').click()
    await expect(byName('heading', 'chargeCard')).toBeVisible()
    await expect(call('getToken')).toBeVisible()
    await trail.getByRole('button', { name: 'Place order' }).click()
    await expect(graph).toHaveAttribute('data-detail-depth', '1')
    await expect(byName('heading', 'Place order')).toBeVisible()
    await point('Payments').click()
    await expect(point('Payment gateway')).toBeVisible()
    await tab('Network')
    await point('chargeCard').click()
    await expect(point('authorize')).toBeVisible()
    await point('authorize').click()
    await expect(byName('heading', 'authorize')).toBeVisible()
    await byName('button', 'Overview').click()
    await expect(main.locator('[data-node]')).toHaveCount(8)
    await expect(trail).toHaveCount(0)
    await expect(point('Payments')).toBeVisible()
    await tab('Ring')
    await byName('textbox', 'Ask about architecture').fill('How do refunds work?')
    await byName('button', 'Ask agent about architecture').click()
    await expect(byName('heading', 'Cancel order')).toBeVisible()
    await expect(point('Payments')).toHaveAttribute('data-traced', 'true')
    await expect(point('Shopping cart')).not.toHaveAttribute('data-traced', 'true')
    await byName('button', 'Clear answer').click()
    await byName('button', 'Confirm').click()
    await expect(byName('region', 'Architecture inspector')).toContainText('Confirmed')
    await byName('button', 'Edit concept').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Refund order')
    await dialog.getByRole('button', { name: 'Save and confirm' }).click()
    await expect(point('Refund order')).toBeVisible()
    await byName('region', 'Implementation evidence').getByRole('link').first().click()
    await expect(byName('heading', 'cancelOrder')).toBeVisible()
    await tab('Architecture')
    await expect(point('Refund order')).toBeVisible()
    await tab('Implementation')
    await point('Orders').click()
    await expect(point('submitOrder')).toBeVisible()
    await point('submitOrder').click()
    await expect(point('chargeCard')).toBeVisible()
    await byName('button', 'Back to previous node').click()
    await expect(byName('heading', 'Orders')).toBeVisible()
    assert.equal(answered, 0)
    await fit()
    await byName('button', 'Explore 4 symbols').click()
    await expect(main.locator('[data-node]')).toHaveCount(4)
    await byName('button', 'All symbols').click()
    await point('submitOrder').click()
    await expect(byName('heading', 'submitOrder')).toBeVisible()
    await expect(point('submitOrder')).toHaveAttribute('aria-pressed', 'true')
    await expect(main.locator('[data-node]')).toHaveCount(9)
    await point('logPayment').hover()
    await expect(call('logPayment')).toHaveAttribute('data-highlighted', '')
    await page.mouse.move(0, 0)
    await shot('graph')
    await fit()
    await tab('Network')
    await call('chargeCard').click()
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(byName('heading', 'chargeCard')).toBeVisible()
    await expect(main).toContainText('src/payments/card.ts:87')
    await tab('Impact')
    await expect(sankey).toHaveCount(0)
    await expect(main).toContainText('Related tests')
    await expect(main.getByRole('region', { name: 'Related tests' })).toContainText('checkoutTest')
    await expect(point('checkoutTest')).toHaveAttribute('data-traced', 'true')
    await expect(point('getToken')).toHaveCount(0)
    await shot('impact')
    await tab('Network')
    await expect(point('chargeCard')).toHaveAttribute('aria-pressed', 'true')
    await tab('Ring')
    await byName('button', 'Back to previous node').click()
    await expect(byName('heading', 'submitOrder')).toBeVisible()
    await tab('Explorer')
    await call('logPayment').click()
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(point('logPayment')).toHaveAttribute('aria-pressed', 'true')
    await byName('button', 'Back to previous node').click()
    await expect(byName('heading', 'submitOrder')).toBeVisible()
    await tab('Explorer')
    const list = byName('region', 'Code explorer')
    await byName('searchbox', 'Search code').fill('logPayment')
    await expect(list.getByRole('button')).toHaveCount(1)
    await list.getByRole('button').click()
    await expect(byName('heading', 'logPayment')).toBeVisible()
    await tab('Modules')
    await list.getByRole('button', { name: 'Orders', exact: true }).click()
    await byName('button', 'Browse 4 files').click()
    await byName('searchbox', 'Search code').fill('src/orders/checkout.ts')
    await expect(list.getByRole('button')).toHaveCount(1)
    await list.getByRole('button', { name: /checkout.ts/ }).click()
    await byName('button', 'Explore 1 symbol').click()
    await tab('Graph')
    await expect(point('submitOrder')).toBeVisible()
    await point('submitOrder').press('Enter')
    await expect(point('chargeCard')).toBeVisible()
    await fit()
    await page.goto(origin + '?example&role=em#/code-intelligence?repo=checkout-api&level=Architecture')
    await expect(point('Place order')).toBeVisible()
    await tab('Domain models')
    await expect(main).toContainText('No domain models on this map')
    await expect(main.locator('[data-node]')).toHaveCount(0)
    await tab('Architecture')
    await byName('button', 'Find domain models').click()
    await expect(point('Order')).toHaveAttribute('data-kind', 'Domain model')
    await expect(point('Order')).toHaveAttribute('aria-pressed', 'true')
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await byName('button', 'Details').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Find relationships' }).click()
    await expect(main).toContainText('1 new model relationship')
    await expect(point('Payment')).toHaveAttribute('data-kind', 'Domain model')
    await point('Payment').click()
    await expect(point('Payment')).toHaveAttribute('aria-pressed', 'true')
    await byName('button', 'Details').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Order.payment · L6' }).click()
    await expect(inspector.locator('pre')).toContainText('payment: Payment')
    await point('Order · Model').click()
    await expect(point('Order · interface')).toBeVisible()
    await byName('button', 'Details').click()
    await expect(page.getByRole('dialog')).toContainText('Inferred model relationship')
    await page.keyboard.press('Escape')
    await fit()
    await point('Order · interface').click()
    await expect(inspector.locator('pre')).toContainText('export interface Order')
    await expect(point('Order · Model')).toBeVisible()
    await point('Order · Model').click()
    await expect(point('Order')).toHaveAttribute('aria-pressed', 'true')
    await point('submitOrder').click()
    await expect(point('Order · Model')).toBeVisible()
    await tab('Impact')
    await expect(point('Order · Model')).toHaveCount(0)
    await tab('Domain models')
    await expect(main.locator('[data-node]')).toHaveCount(2)
    await expect(main).toContainText('1 relationship')
    await expect(point('Place order')).toHaveCount(0)
    await expect(point('Order')).toHaveCount(0)
    await expect(point('Storage · 1')).toHaveAttribute('aria-description', /1 outgoing/)
    await expect(point('Payments · 1')).toHaveAttribute('aria-description', /1 incoming/)
    const moduleLink = byName('button', 'Storage ↔ Payments · 1 relationship')
    const midpoint = async (path) =>
      path.evaluate((el) => {
        const p = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM())
        return [p.x, p.y]
      })
    await expect(moduleLink).toBeVisible()
    await page.mouse.move(...(await midpoint(moduleLink)))
    await expect(main.locator('[data-node][data-edge-endpoint]')).toHaveCount(2)
    await page.mouse.click(...(await midpoint(moduleLink)))
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(main.locator('.ds-flow-headings')).toContainText('StoragePayments')
    await expect(point('Order')).toHaveAttribute('data-stage', '0')
    await expect(point('Payment')).toHaveAttribute('data-stage', '1')
    const band = main.locator('[data-map-link]')
    await expect(band).toHaveCount(1)
    await page.mouse.click(...(await midpoint(band)))
    const evidence = page.getByRole('dialog', { name: 'Order → Payment' })
    await expect(evidence).toContainText('Order.payment')
    await expect(evidence.locator('pre')).toContainText('payment: Payment')
    await page.keyboard.press('Escape')
    await point('Payment').click()
    await expect(main.locator('.cg-stage')).toHaveAttribute('data-inspector', 'false')
    await byName('button', 'Details').click()
    await expect(page.getByRole('dialog')).toContainText('Storage → Payments')
    await page.keyboard.press('Escape')
    await expect(main.locator('.cg-impact-count')).toContainText('1 direct · 0 indirect · 1 module')
    await tab('Impact')
    await byName('button', 'Details').click()
    await expect(page.getByRole('dialog').getByRole('region', { name: 'Direct dependents' })).toContainText(
      'Order',
    )
    await page.keyboard.press('Escape')
    await expect(main.locator('.ds-flow-headings')).toContainText('ChangeDirect')
    await expect(point('Payment')).toHaveAttribute('data-stage', '0')
    await expect(point('Order')).toHaveAttribute('data-stage', '1')
    await band.press('Enter')
    const change = page.getByRole('dialog', { name: 'Payment may affect Order' })
    await expect(change).toContainText('Order.payment')
    await expect(change.locator('pre')).toContainText('payment: Payment')
    await page.keyboard.press('Escape')
    await fit()
    await tab('Connections')
    await expect(point('Payment')).toHaveAttribute('data-stage', '1')
    await trail.getByRole('button', { name: 'Storage ↔ Payments' }).click()
    await expect(main.locator('.ds-flow-headings')).toContainText('StoragePayments')
    await byName('button', 'Overview').press('Enter')
    await expect(moduleLink).toBeFocused()
    await tab('Network')
    await moduleLink.press('Space')
    await expect(main.locator('.ds-flow-headings')).toContainText('StoragePayments')
    await byName('button', 'Back to previous node').click()
    await point('Payments · 1').click()
    await expect(byName('button', 'Model scope, Payments')).toBeVisible()
    await expect(main.locator('[data-node]')).toHaveCount(1)
    await expect(point('Order')).toHaveCount(0)
    await point('Payment').click()
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(main.locator('[data-node]')).toHaveCount(2)
    await expect(byName('region', 'Implementation evidence')).toHaveCount(0)
    await expect(byName('region', 'Architecture inspector')).toHaveCount(0)
    await expect(band).toHaveCount(1)
    await band.press('Enter')
    await expect(page.getByRole('dialog').locator('pre')).toContainText('payment: Payment')
    await page.keyboard.press('Escape')
    await point('Order').click()
    await expect(point('Order')).toHaveAttribute('aria-pressed', 'true')
    await expect(byName('button', 'Model scope, Storage')).toBeVisible()
    await expect(point('Order · interface')).toHaveCount(0)
    await tab('Impact')
    await expect(main).toContainText('No saved model fields reference Order')
    await expect(main.locator('[data-node]')).toHaveCount(1)
    await expect(point('Payment')).toHaveCount(0)
    await trail.getByRole('button', { name: 'Storage' }).click()
    await expect(main.locator('[data-node]')).toHaveCount(1)
    await byName('button', 'Back to previous node').click()
    await expect(point('Payments · 1')).toBeVisible()
    await byName('button', 'Model scope, All modules').click()
    await page.getByRole('option', { name: 'All models', exact: true }).click()
    await expect(point('Payment')).toBeVisible()
    await expect(point('Order')).toBeVisible()
    await fit()
    await tab('Architecture')
    await page.reload()
    await expect(point('Place order')).toBeVisible()
    const discovery = byName('button', 'Discover on zoom')
    await expect(discovery).toHaveAttribute('aria-pressed', 'false')
    await discovery.click()
    await point('Place order').click()
    await expect(point('Order pricing')).toBeVisible()
    await point('Order pricing').click()
    await expect(point('Promotion rules')).toBeVisible()
    await expect(sankey).toHaveAttribute('aria-selected', 'true')
    await expect(main).toContainText('1 new relationship')
    await fit()
    await shot('discovery')
    await point('Promotion rules').click()
    await expect(main).toContainText('No new connections found.')
    await trail.getByRole('button', { name: 'Place order' }).click()
    await expect(point('Order pricing')).toBeVisible()
    await point('submitOrder').click()
    await point('chargeCard').click()
    await expect(point('Card authorization')).toBeVisible()
    await expect(point('authorize')).toBeVisible()
    await shot('symbol-discovery')
    await point('Card authorization').click()
    await expect(byName('region', 'Architecture inspector')).toContainText('Inferred')
    assert.equal(answered, 0)
    await page.goto(
      origin +
        '?example&role=em#/code-intelligence?repo=checkout-api&level=Modules&node=module%3Asrc%2Fstorage',
    )
    await page.reload()
    await expect(byName('heading', 'Storage')).toBeVisible()
    await byName('button', 'Smart analyze').click()
    const moduleDialog = page.getByRole('dialog', { name: 'Smart analyze' })
    await expect(moduleDialog).toContainText('Storage')
    await expect(moduleDialog).toContainText('Declarations 1–1 of 1')
    await moduleDialog.getByRole('button', { name: 'Analyze module' }).click()
    await expect(byName('button', 'Model scope, Storage')).toBeVisible()
    await expect(point('Order')).toBeVisible()
    await expect(main.locator('[data-node]')).toHaveCount(1)
    await expect(main).toContainText('1 new model')
    await fit()
    await byName('button', 'Smart analyze').click()
    await moduleDialog.getByRole('button', { name: 'Analyze module' }).click()
    await expect(main).toContainText('No new models or relationships')
    assert.equal(answered, 0)
    await page.goto(origin + '?example&role=ic#/extensions')
    await expect(byName('button', 'Install Code intelligence')).toBeVisible()
    await expect(byName('region', 'Infrastructure')).toHaveCount(0)
    assert.equal(reads, 0)
    await page.goto(url)
    await byName('button', 'Remove Code intelligence').click()
    await expect(byName('button', 'Install Code intelligence')).toBeVisible()
    await page.addInitScript(() => {
      const schedule = window.setInterval.bind(window)
      window.setInterval = (cb, time, ...args) => schedule(cb, time === 60000 ? 750 : time, ...args)
    })
    await page.goto(origin + '?role=em#/code-intelligence')
    await expect(main).toContainText('Select a repository above')
    assert.equal(reads, 0)
    await page.goto(origin + '?role=em#/code-intelligence?repo=' + id)
    await expect(point('Payments')).toBeVisible()
    await expect(byName('link', 'View in Knowledge')).toBeVisible()
    await fit()
    await byName('button', 'Understand repository').click()
    await page.getByText('Update automatically on new commits').click()
    await page.getByRole('button', { name: 'Build architecture', exact: true }).click()
    await expect(point('Place order')).toBeVisible({ timeout: 12000 })
    assert.equal(answered, 1)
    assert.equal(state.version, 1)
    await expect(byName('button', 'Stop watching')).toBeVisible()
    commit = '234abcd'.padEnd(40, '0')
    await expect(main).toContainText(commit.slice(0, 8), { timeout: 15000 })
    assert.equal(state.version, 2)
    assert.equal(state.saved.graph.commit, commit)
    await byName('button', 'Stop watching').click()
    await page.reload()
    await expect(point('Place order')).toBeVisible()
    await byName('textbox', 'Ask about architecture').fill('What requests payment?')
    await byName('button', 'Ask agent about architecture').click()
    await expect(main).toContainText('Checkout requests a charge.')
    await expect(point('Payments')).toHaveAttribute('data-traced', 'true')
    await point('Place order').click()
    await page.waitForTimeout(500)
    assert.equal(discoveries.length, 0)
    await discovery.click()
    await page.getByRole('button', { name: 'Enable discovery' }).click()
    await expect(point('Order pricing')).toBeVisible()
    assert.equal(state.version, 3)
    assert.equal(discoveries.length, 1)
    await byName('button', 'Overview').click()
    await point('Place order').click()
    await page.waitForTimeout(550)
    assert.equal(discoveries.length, 1)
    delay = true
    await point('Payments').click()
    await expect.poll(() => discoveries.length).toBe(2)
    await trail.getByRole('button', { name: 'Place order' }).click()
    await page.waitForTimeout(1100)
    assert.equal(state.version, 3)
    delay = false
    invalid = true
    await point('Order pricing').click()
    await expect(byName('button', 'Retry discovery')).toBeVisible()
    assert.equal(state.version, 3)
    invalid = false
    await byName('button', 'Retry discovery').click()
    await expect(point('Promotion rules')).toBeVisible()
    assert.equal(state.version, 4)
    await point('getTotal').click()
    await expect(inspector.locator('pre')).toContainText('local-only')
    await expect(call('applyPromo')).toHaveText('promo')
    await expect(inspector.locator('pre button')).toHaveCount(1)
    await expect(main).toContainText('No new connections found.')
    assert.equal(discoveries.at(-1).focusSymbol, 5)
    await discovery.click()
    await byName('button', 'Overview').click()
    await page.reload()
    await expect(point('Promotion rules')).toBeVisible()
    await expect(discovery).toHaveAttribute('aria-pressed', 'false')
    invalid = true
    await byName('button', 'Update architecture').click()
    await page.getByRole('button', { name: 'Build architecture', exact: true }).click()
    await expect(main).toContainText('invalid graph')
    await expect(point('Place order')).toBeVisible()
    assert.equal(state.version, 4)
    invalid = false
    await point('Order records').click()
    const requests = discoveries.length
    await discovery.click()
    await expect(page.getByRole('dialog')).toContainText('field')
    await page.getByRole('button', { name: 'Enable discovery' }).click()
    await expect(point('Order')).toHaveAttribute('data-kind', 'Domain model')
    await expect(main).toContainText('1 new domain model')
    await point('Order').click()
    await expect(point('Payment')).toHaveAttribute('data-kind', 'Domain model')
    await byName('button', 'Details').click()
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Order.payment · L6' })).toBeVisible()
    await page.keyboard.press('Escape')
    assert.equal(discoveries.length, requests + 2)
    assert.deepEqual(discoveries.at(-1).fields[24], [['payment', 'Payment', false, null]])
    assert.equal(state.saved.graph.links.at(-1).field, 'payment')
    assert.equal(state.version, 6)
    await trail.getByRole('button', { name: 'Order records', exact: true }).click()
    await point('Order').click()
    await page.waitForTimeout(550)
    assert.equal(discoveries.length, requests + 2)
    await discovery.click()
    await byName('button', 'Overview').click()
    const saved = state.saved.graph
    while (saved.nodes.length < 50) {
      const i = saved.nodes.length
      saved.nodes.push({ ...saved.nodes[5], name: i === 49 ? 'Reverse settlement' : 'Workflow ' + i })
      saved.links.push({ from: 1, to: i, relation: 'starts', confidence: 'medium' })
    }
    await page.reload()
    await expect(main.locator('[data-node]')).toHaveCount(24)
    await expect(point('Reverse settlement')).toHaveCount(0)
    await byName('button', 'Find a concept').click()
    const finder = page.getByRole('dialog', { name: 'Find a concept' })
    const search = finder.getByRole('searchbox', { name: 'Search concepts' })
    await search.fill('unmatched')
    await expect(finder).toContainText('No matching concepts')
    await search.fill('settlement')
    await shot('concept-search')
    await finder.getByRole('button', { name: /Reverse settlement/ }).click()
    await expect(point('Reverse settlement')).toHaveAttribute('aria-pressed', 'true')
    await expect(point('Shopping cart')).toBeVisible()
    await discovery.click()
    await page.getByRole('button', { name: 'Enable discovery' }).click()
    await expect(point('Refund processing')).toBeVisible()
    assert.equal(discoveries.at(-1).firstNew, 50)
    assert.equal(discoveries.at(-1).focus, 49)
    assert.equal(state.saved.graph.nodes.length, 51)
    await fit()
    const toKeep = state.saved.graph.nodes.slice(0, 8)
    state.saved.graph.nodes = toKeep
    state.saved.graph.links = state.saved.graph.links.filter((l) => l.from < 8 && l.to < 8)
    await page.reload()
    await expect(point('Place order')).toBeVisible()
    const start = state.version
    await byName('button', 'Smart analyze').click()
    await expect(moduleDialog).toContainText('2 module requests')
    await moduleDialog.getByRole('button', { name: 'Analyze all modules' }).click()
    await expect(main).toContainText('2 new models · 1 new relationship · 1 across modules')
    assert.equal(state.version, start + 3)
    assert.deepEqual(
      scans.map((c) => c.task),
      ['module-models', 'module-models', 'cross-module-relationships'],
    )
    assert.deepEqual(state.saved.graph.nodes.slice(0, 8), toKeep)
    await point('Storage · 1').press('Enter')
    await expect(point('Order')).toBeFocused()
    await expect(main).toContainText('0 local relationships · 1 across modules')
    await byName('button', 'Overview').press('Enter')
    await expect(point('Storage · 1')).toBeFocused()
    assert.equal(state.version, start + 3)
    await byName('button', 'View across modules').click()
    await expect(byName('button', 'Model scope, Across modules')).toBeVisible()
    await point('Order').click()
    await expect(point('Payment')).toBeVisible()
    await expect(main.locator('.cg-stage')).toHaveAttribute('data-inspector', 'false')
    await byName('button', 'Details').click()
    await expect(page.getByRole('dialog')).toContainText('Storage → Payments')
    await page.keyboard.press('Escape')
    await fit()
    const before = reads
    await page.goto(origin + '?role=em#/code-intelligence?repo=missing')
    await expect(main).toContainText('no longer registered')
    assert.equal(reads, before)
    assert.deepEqual(errors, [])
    console.log('Code intelligence and catalog passed at ' + width)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
