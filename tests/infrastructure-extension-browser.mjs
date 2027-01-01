// Run after the release API and client builds. All Kubernetes data below is synthetic.
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

const api = 'http://127.0.0.1:5188'
const base = api + '/api/v1/workspaces/personal'
const setup = base + '/infrastructure/setup'
const snapshot = base + '/infrastructure'
const read = async (url) => (await fetch(url)).json()
async function measure(operation, run) {
  const timings = []
  for (let i = 0; i < 100; i++) {
    const start = performance.now()
    await run()
    timings.push(performance.now() - start)
  }
  timings.sort((a, b) => a - b)
  console.log(
    'Two clusters',
    operation,
    'n=100 · p50/p95/p99/max ms',
    [49, 94, 98, 99].map((i) => timings[i].toFixed(2)),
    'misses',
    timings.filter((t) => t >= 200).length,
  )
}
const dir = await mkdtemp(join(tmpdir(), 'span-extension-'))
const names = ['checkout', 'payments', 'ledger']
const metadata = (name) => ({
  name,
  namespace: 'shop',
  generation: 1,
  annotations: { 'span.dev/depends-on': names[names.indexOf(name) + 1] ?? '' },
})
const services = names.map((name) => ({ metadata: metadata(name), spec: { selector: { app: name } } }))
const deployments = names.map((name) => ({
  metadata: metadata(name),
  spec: { replicas: 3, template: { metadata: { labels: { app: name } } } },
  status: { observedGeneration: 1, availableReplicas: name === 'ledger' ? 1 : 3 },
}))
try {
  await writeFile(
    join(dir, 'kubectl'),
    `#!/bin/sh
if [ -f "$(dirname "$0")/offline" ]; then exit 1; fi
case "$2" in east|west) ;; *) exit 1;; esac
case "$*" in
 "--context $2 --namespace shop --request-timeout=8s get services --ignore-not-found -o json") echo '${JSON.stringify({ items: services })}';;
 "--context $2 --namespace shop --request-timeout=8s get deployments.apps --ignore-not-found -o json") echo '${JSON.stringify({ items: deployments })}';;
 *) exit 1;;
esac
`,
    { mode: 0o700 },
  )
  delete process.env.SPAN_INFRA_CONFIG
  process.env.PATH = dir + ':' + process.env.PATH
  await isolatedWorkspace(async (restart) => {
    const server = await preview({
      configFile: false,
      preview: {
        host: '127.0.0.1',
        port: 5359,
        strictPort: true,
        proxy: { '/api': { target: api, changeOrigin: true, headers: { Origin: api } } },
      },
    })
    const browser = await chromium.launch({
      executablePath:
        process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    })
    const page = await browser.newPage({ viewport: { width: 1250, height: 885 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(7000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const tab = (name) => page.getByRole('tab', { name, exact: true })
    const shot = async (name) => {
      if (process.env.CAPTURE) await page.screenshot({ path: join(process.env.CAPTURE, name + '.png') })
    }
    const site = server.resolvedUrls.local[0] + '?role=em#/infrastructure'
    try {
      await page.goto(site)
      await button('Manage extension').click()
      await button('Enable extension').click()
      for (const context of ['east', 'west']) {
        await button('Add cluster').click()
        const modal = page.getByRole('dialog')
        await modal.getByLabel('Kubernetes context').fill(context)
        await modal.getByLabel('Namespace', { exact: true }).fill('shop')
        if (context === 'west') {
          await button('Environment, Production').click()
          await page.getByRole('option', { name: 'Staging' }).click()
        }
        await button('Enable discovery').click()
        await expect(modal).toContainText('3 services · 2 dependencies')
        await page.keyboard.press('Escape')
      }
      await shot('clusters')
      const state = await read(snapshot)
      assert.equal(state.scopes.length, 2)
      const ids = state.scopes.flatMap((s) => s.services.map((r) => r.id))
      assert.equal(new Set(ids).size, 6)
      for (const s of state.scopes)
        for (const e of s.observations)
          assert.ok(
            s.services.some((r) => r.id === e.service) && (!e.to || s.services.some((r) => r.id === e.to)),
          )
      await tab('Topology').click()
      await expect(page).toHaveURL(/#\/infrastructure\?view=topology/)
      await expect(tab('Topology')).toHaveAttribute('aria-selected', 'true')
      await expect(tab('Explorer')).toHaveCount(0)
      await expect(page.locator('.infra-body .ds-radial-canvas')).toBeVisible()
      const graph = page.locator('.kg-page')
      const canvas = graph.locator('.ds-radial-canvas')
      await expect(canvas).toHaveAccessibleName('Infrastructure topology')
      await expect(graph.locator('[data-node]')).toHaveCount(16)
      await expect(tab('Ring')).toHaveAttribute('aria-selected', 'true')
      const modal = page.locator('dialog[data-size="corner"]')
      const node = (cluster, name) => {
        const id = state.scopes.find((s) => s.context === cluster).services.find((r) => r.name === name).id
        return graph.locator('[data-node="' + id + '"]')
      }
      await expect(page.locator('.infra-inspector')).toHaveCount(0)
      await expect(modal).toHaveCount(0)
      const before = await canvas.getAttribute('viewBox')
      await shot('knowledge-topology')
      const ledger = node('east', 'ledger')
      await expect(graph.locator('.ds-radial-ambient, .ds-radial-alert-pulse')).toHaveCount(0)
      await expect(graph.locator('[data-node][data-attention]')).toHaveCount(4)
      await ledger.hover()
      await expect(page.locator('.ds-radial-hint')).toContainText('1/3 replicas available')
      await expect(graph.locator('.ds-radial-highlight').first()).toBeVisible()
      await expect(canvas).toHaveAttribute('viewBox', before)
      await expect(modal).toHaveCount(0)
      await shot('knowledge-hover')
      await node('east', 'ledger').click()
      await expect(modal).toBeVisible()
      await expect(modal).toContainText('1/3 replicas available')
      await expect(modal).toContainText('east · shop · Production')
      await expect(page.locator('.ds-radial-hint')).toHaveCount(0)
      await expect(graph.locator('[data-flat] [data-marker]')).toHaveCount(16)
      const box = await modal.boundingBox()
      assert.ok(box.x + box.width > 1225 && box.y + box.height > 840)
      await page.mouse.move(350, 180)
      await shot('knowledge-service')
      await modal.getByRole('button', { name: /Required by.*payments/ }).click()
      await expect(modal.locator('h2')).toHaveText('payments')
      await page.keyboard.press('Escape')
      await expect(modal).toHaveCount(0)
      await expect(canvas).toHaveAttribute('viewBox', before)
      await node('east', 'ledger').focus()
      await page.keyboard.press('Enter')
      await expect(modal).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(node('east', 'ledger')).toBeFocused()
      await tab('Free').click()
      const free = await canvas.getAttribute('viewBox')
      await ledger.click()
      await expect(modal).toBeVisible()
      await expect
        .poll(async () => Number((await canvas.getAttribute('viewBox')).split(' ')[2]))
        .toBeLessThan(Number(free.split(' ')[2]))
      await graph.locator('.kg-tools').click({ position: { x: 3, y: 3 } })
      await expect(modal).toHaveCount(0)
      await expect(canvas).toHaveAttribute('viewBox', free)
      await tab('Ring').click()
      await page.getByLabel('Search topology').fill('west')
      await expect(graph.locator('[data-node]')).toHaveCount(8)
      await page.getByLabel('Search topology').fill('')
      await expect(graph.locator('[data-node]')).toHaveCount(16)
      await page.goto(site.replace('#/infrastructure', '#/knowledge?domain=Infrastructure'))
      await button('Search filters, Infrastructure').click()
      await button('Filter domain, Infrastructure').click()
      await page.getByRole('option', { name: 'All domains' }).click()
      await expect(page).toHaveURL(/#\/knowledge$/)
      await expect(graph.locator('[data-node]')).toHaveCount(11)
      await page.keyboard.press('Escape')
      await button('Search filters').click()
      await button('Filter domain, All domains').click()
      await page.getByRole('option', { name: 'Infrastructure', exact: true }).click()
      await expect(button('Search filters, Infrastructure')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(graph.locator('[data-node]')).toHaveCount(16)
      for (const [name, url] of [
        ['snapshot', snapshot],
        ['settings', setup],
      ]) {
        await measure(name + ' GET', async () => {
          const body = await read(url)
          assert.equal((body.scopes ?? body.clusters).length, 2)
        })
      }
      if (process.env.CAPTURE && process.env.DEMO) {
        const size = { width: 1250, height: 886 }
        const demo = await browser.newPage({
          viewport: size,
          reducedMotion: 'no-preference',
          recordVideo: { dir, size },
        })
        demo.setDefaultTimeout(7000)
        demo.on('pageerror', (e) => errors.push(e.message))
        await demo.goto(site)
        await expect(demo.locator('.infra-summary')).toContainText('6 services')
        await demo.waitForTimeout(1700)
        await demo.getByRole('tab', { name: 'Topology', exact: true }).click()
        const focus = demo.locator('[data-node="' + (await ledger.getAttribute('data-node')) + '"]')
        await expect(demo.locator('.ds-radial-ambient').first()).toHaveAttribute('stroke', '#fff')
        await expect(demo.locator('.ds-radial-alert-pulse')).toHaveCount(4)
        await demo.waitForTimeout(1800)
        await focus.hover()
        await expect(demo.locator('.ds-radial-hint')).toContainText('1/3 replicas available')
        await demo.waitForTimeout(1650)
        await focus.click()
        await demo.mouse.move(340, 180)
        await expect(demo.locator('.infra-preview h2')).toHaveText('ledger')
        await demo.waitForTimeout(1500)
        await demo.screenshot({ path: join(process.env.CAPTURE, 'knowledge-focus.png') })
        await demo.waitForTimeout(900)
        await demo.getByRole('button', { name: /Required by.*payments/ }).click()
        await demo.waitForTimeout(2150)
        await demo.locator('.kg-tools').click({ position: { x: 3, y: 3 } })
        await demo.waitForTimeout(1500)
        const video = demo.video()
        await demo.close()
        await video.saveAs(join(process.env.CAPTURE, 'knowledge-walkthrough.webm'))
      }
      await page.goto(site + '?view=topology')
      await button('Filter cluster, All clusters').click()
      await page.getByRole('option', { name: 'west / shop' }).click()
      await expect(graph.locator('[data-node]')).toHaveCount(8)
      await button('Filter cluster, west / shop').click()
      await page.getByRole('option', { name: 'All clusters' }).click()
      await button('Filter environment, All environments').click()
      await page.getByRole('option', { name: 'Staging' }).click()
      await expect(graph.locator('[data-node]')).toHaveCount(8)
      await expect(node('east', 'payments')).toHaveCount(0)
      await expect(page).toHaveURL(/#\/infrastructure\?view=topology&environment=Staging/)
      await expect(tab('Topology')).toHaveAttribute('aria-selected', 'true')
      await node('west', 'payments').click()
      await button('Investigate').click()
      await expect(page.locator('.investigation').last()).toContainText('west')
      await expect(page.locator('.investigation').last()).toContainText('ledger')
      await expect(page.getByRole('heading', { name: /Infrastructure alerts/ })).toContainText('Staging')
      await tab('Resources').click()
      await button('Flagged only').click()
      await expect(page.locator('.infra-graph .infra-row')).toHaveCount(2)
      await button('Flagged only').click()
      await page.getByLabel('Search resources').fill('ledger')
      await expect(page.locator('.infra-graph')).not.toContainText('payments')
      await tab('Runbooks').click()
      await expect(page.locator('.infra-body')).toContainText('No runbook')
      await tab('Overview').click()
      await expect(page.locator('.infra-body')).toContainText('west / shop')
      await tab('Integrations').click()
      await button('Manage west / shop').click()
      await button('Pause').click()
      await expect(page.getByRole('dialog')).toContainText('Discovery paused')
      await page.keyboard.press('Escape')
      await expect
        .poll(async () => (await read(snapshot)).scopes.map((s) => s.status))
        .toEqual(['ready', 'disabled'])
      await button('Disable extension').click()
      await expect(button('Enable extension')).toBeVisible()
      assert.equal((await read(snapshot)).status, 'disabled')
      await restart()
      await expect.poll(async () => (await read(snapshot)).scopes?.length).toBe(2)
      const info = await read(setup)
      assert.equal(info.enabled, false)
      assert.equal((await read(base)).data.items.filter((i) => i.service).length, 6)
      const update = async (clusters, status = 200, method = 'PUT') => {
        const response = await fetch(setup, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'If-Match': '"2"',
            'X-Connection-Version': String(info.version),
          },
          body: method === 'PUT' ? JSON.stringify({ enabled: true, clusters }) : undefined,
        })
        assert.equal(response.status, status, await response.text())
      }
      const [east, west] = info.clusters
      await update([east, east], 422)
      await update(
        Array.from({ length: 9 }, (_, i) => ({ ...east, context: 'cluster-' + i })),
        422,
      )
      await update(
        [east, west].map((s) => ({ ...s, metricsUrl: 'http://localhost:8428' })),
        422,
      )
      await update([], 409, 'DELETE')
      await update([east, { ...west, context: 'missing', paused: false }])
      await expect
        .poll(async () => (await read(snapshot)).scopes.map((s) => s.status))
        .toEqual(['ready', 'unavailable'])
      await update([east], 412)
      await page.goto(site + '?view=overview&environment=Staging')
      await page.reload()
      await expect(page.locator('.infra-body')).toContainText('Incident coverage is incomplete')
      await expect(page.locator('.infra-body')).not.toContainText('No open incidents')
      await tab('Integrations').click()
      await button('Manage missing / shop').click()
      await button('Disconnect').click()
      await expect(button('Manage missing / shop')).toHaveCount(0)
      await expect.poll(async () => (await read(snapshot)).status).toBe('ready')
      assert.equal((await read(setup)).clusters.length, 1)
      const retired = JSON.stringify(['west', 'shop'])
      await page.goto(site + '?view=overview&scope=' + encodeURIComponent(retired))
      await expect(button('Filter cluster, Unavailable cluster')).toBeVisible()
      await tab('Resources').click()
      await expect(page.locator('.infra-summary')).toContainText('0 services')
      await tab('Topology').click()
      await expect(graph).toContainText('No infrastructure in this selection')
      await tab('Overview').click()
      await expect(button('Filter cluster, Unavailable cluster')).toBeVisible()
      await page.goto(
        server.resolvedUrls.local[0] +
          '?role=em#/knowledge?domain=Infrastructure&scope=' +
          encodeURIComponent(retired),
      )
      await page.getByRole('link', { name: 'Open Infrastructure' }).click()
      await expect(button('Filter cluster, Unavailable cluster')).toBeVisible()
      await button('Filter cluster, Unavailable cluster').click()
      await page.getByRole('option', { name: 'All clusters' }).click()
      await expect(page.locator('.infra-summary')).toContainText('3 services')
      await button('Filter environment, All environments').click()
      await page.getByRole('option', { name: 'Staging' }).click()
      await page.setViewportSize({ width: 390, height: 844 })
      await tab('Topology').click()
      await expect(graph).toContainText('No infrastructure in this selection')
      await button('Filter environment, Staging').click()
      await page.getByRole('option', { name: 'All environments' }).click()
      await expect(canvas).toBeVisible()
      await expect.poll(() => graph.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await node('east', 'ledger').click()
      await expect(modal).toBeVisible()
      const mobile = await modal.boundingBox()
      assert.ok(mobile.x >= 0 && mobile.x + mobile.width <= 390 && mobile.y + mobile.height <= 844)
      const mobileNode = await ledger.boundingBox()
      assert.ok(mobileNode.y + mobileNode.height < mobile.y)
      await shot('knowledge-mobile')
      const config = await read(setup)
      await measure('settings PUT', async () => {
        const response = await fetch(setup, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'If-Match': '"2"',
            'X-Connection-Version': String(config.version),
          },
          body: JSON.stringify({
            enabled: true,
            clusters: [east, west].map((s) => ({ ...s, paused: true })),
          }),
        })
        assert.equal(response.status, 200)
        config.version = (await response.json()).version
      })
      // Fail discovery after a restart, before the new incident has a recovery checkpoint.
      const enable = await fetch(setup, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'If-Match': '"2"',
          'X-Connection-Version': String(config.version),
        },
        body: JSON.stringify({ enabled: true, clusters: [east, west] }),
      })
      assert.equal(enable.status, 200)
      await expect.poll(async () => (await read(snapshot)).status).toBe('ready')
      const created = await fetch(base + '/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'If-Match': '"2"' },
        body: JSON.stringify({
          id: 'east-outage',
          title: 'East checkout outage',
          incident: {
            serviceId: ids[0],
            environment: 'Production',
            severity: 'SEV2',
            at: Date.now() - 60000,
          },
        }),
      })
      assert.equal(created.status, 201)
      await writeFile(join(dir, 'offline'), '')
      await restart()
      await expect.poll(async () => (await read(snapshot)).status).toBe('unavailable')
      await page.goto(site + '?view=overview&environment=Production')
      await page.reload()
      await expect(page.locator('.infra-body')).toContainText('unavailable')
      await expect(page.locator('.infra-body')).toContainText('East checkout outage')
      await expect(page.locator('.infra-summary')).toContainText('1 open incident')
      await expect(page.locator('.infra-summary')).toContainText('0 services')
      await expect(page.locator('.infra-body')).not.toContainText('No open incidents')
      await tab('Investigations').click()
      await expect(page.locator('.infra-body')).toContainText('East checkout outage')
      await expect(page.locator('.ops-alert')).toHaveCount(0)
      assert.deepEqual(errors, [])
      console.log(
        'Verified two clusters, isolation, topology, drilldown, restart, pause, removal, conflicts and partial outage.',
      )
    } catch (error) {
      console.error(errors, (await page.locator('body').innerText()).slice(-1300))
      await shot('failure')
      throw error
    } finally {
      await browser.close()
      await server.close()
    }
  })
} finally {
  await rm(dir, { recursive: true, force: true })
}
