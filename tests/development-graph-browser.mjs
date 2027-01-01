import { mockChat } from './agent-browser-fixture.mjs'
// Run after npm run build. Only isolated example data and intercepted responses.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { sampleDevelopment } from '../src/domains/workspace/sampleFlow.ts'
const day = '2026-12-26'
const data = exampleData(day)
const flow = sampleDevelopment(data.items, new Date(day + 'T09:40').getTime())
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 5369, strictPort: true },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 880 }, reducedMotion: 'reduce' })
  const errors = [],
    sent = []
  page.on('pageerror', (e) => errors.push(e.message))
  let enabled = true
  const repo = 'span-example/payments'
  const claim = {
    id: 'qa',
    app: 'slack',
    title: 'Release notes',
    url: '',
    approved: true,
    automatic: true,
    relation: 'custom',
    subject: 'span-example/payments#101',
    object: 'REQ-42',
    pattern: { from: 'pull request', verb: 'implements', to: 'requirement' },
    definition: { status: 'certified', builtin: 'implements', aliases: [] },
    quote: 'span-example/payments#101 implements REQ-42.',
  }
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname
    const json = path.endsWith('/pull-requests')
      ? {
          selection: { flow: enabled, insights: true, repos: [repo] },
          samples: [{ repo, flow: flow.pulls.filter((p) => p.repo === repo) }],
        }
      : path.endsWith('/ai-sync')
        ? {
            version: 1,
            knowledge: { claims: [claim], available: [], selection: null, last: null, next: null },
          }
        : path.endsWith('/knowledge')
          ? [claim]
          : path.endsWith('/infrastructure')
            ? { status: 'disabled' }
            : { revision: 1, data }
    return r.fulfill({ json, headers: { ETag: '"1"' } })
  })
  await page.route('**/answers', (r) => {
    sent.push(r.request().postDataJSON())
    return r.fulfill({
      contentType: 'application/x-ndjson',
      body: '{"text":"Trace captured"}\n{"done":true}\n',
    })
  })
  await mockChat(page)
  const base = server.resolvedUrls.local[0]
  const point = (name) => page.locator('[data-node]').and(page.getByRole('button', { name, exact: true }))
  const ask = async (name) => {
    await point(name).press('Shift+F10')
    await page.getByRole('menuitem', { name: 'Ask agent' }).click()
    await expect(page.locator('.cp-attachment')).toContainText(name)
    const before = sent.length
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByRole('log')).toContainText('Trace captured')
    assert.equal(sent.length, before + 1)
    return sent.at(-1).context
  }
  await page.goto(base + '?example&role=em#/knowledge')
  for (const name of [
    'Trace payment captures',
    'span-example/payments#101',
    'Payments QA 101',
    'Payments build 101',
  ])
    await expect(point(name)).toBeVisible()
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/lifecycle-ring.png' })
  const focus = point('Trace payment captures')
  await focus.press('Enter')
  await expect(page.locator('.ds-flow-headings')).toBeVisible()
  await focus.hover()
  const captions = page.locator('.ds-flow-relation textPath')
  await expect(captions).toHaveText(['← satisfies', '← implements', '← verifies'])
  assert.ok(
    await captions.evaluateAll((labels) =>
      labels.every((label) => {
        const path = document.getElementById(label.getAttribute('href').slice(1))
        return path.getPointAtLength(0).x < path.getPointAtLength(path.getTotalLength()).x
      }),
    ),
  )
  await point('Capture logging').hover()
  await expect(captions).toHaveText(['← satisfies'])
  const map = page.locator('.ds-radial-canvas')
  const view = await map.getAttribute('viewBox')
  const hoverStep = async (name, stage, labels) => {
    const node = point(name)
    await expect(node).toHaveAttribute('data-stage', stage)
    await node.locator('.ds-radial-hit').hover()
    await expect(captions.filter({ visible: true })).toHaveText(labels)
    await expect(map).toHaveAttribute('viewBox', view)
  }
  await hoverStep('Payments QA 101', '2', ['← passed', 'tests'])
  await hoverStep('Payments build 101', '3', ['tests', '← triggers', '← was built from', 'produces'])
  // Direct line hover must reach even the captions suppressed in a crowded bundle.
  await point('Payment gateway').locator('.ds-radial-hit').hover()
  const crowded = await captions.evaluateAll((labels) =>
    labels
      .filter((el) => el.style.visibility === 'hidden')
      .map((el) => {
        const path = document.getElementById(el.getAttribute('href').slice(1))
        const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM())
        return { x: p.x, y: p.y, label: el.textContent, index: path.id.split('-').at(-1) }
      }),
  )
  assert.ok(crowded.length > 1)
  const line = map.locator('[data-highlight-edge]')
  const ends = map.locator('[data-edge-endpoint]')
  const background = map.locator('.ds-radial-background')
  await expect(background).toHaveCSS('opacity', '1')
  const versions = new Set()
  let revealed = 0
  for (const { x, y, label, index } of crowded) {
    await page.mouse.move(x, y)
    await expect(line).toHaveAttribute('data-highlight-edge', index)
    await expect(background).toHaveCSS('opacity', '0.22')
    await expect(line).toHaveCSS('opacity', '1')
    await expect(map.locator('.ds-flow-headings .ds-flow-relation').first()).toHaveCSS('opacity', '0.22')
    await expect(map.locator('[data-flow-hover] .ds-flow-relation')).toHaveCSS('opacity', '1')
    await expect(captions.filter({ visible: true })).toHaveText([label])
    await expect(ends).toHaveCount(2)
    await expect(ends.first()).toHaveCSS('opacity', '1')
    await expect(ends.last()).toHaveCSS('opacity', '1')
    await expect(point('Payment gateway')).toHaveAttribute('data-edge-endpoint', '')
    // An endpoint can already have a label if its stage has enough room.
    const other = ends.and(map.locator('[data-node]:not([data-node="ops-payments"])'))
    await expect(other.locator('.ds-flow-record').first()).toBeVisible()
    revealed += await other.locator('[data-endpoint-only]:visible').count()
    versions.add(await other.getAttribute('data-node'))
    await expect(focus).toHaveAttribute('aria-pressed', 'true')
  }
  assert.equal(versions.size, crowded.length)
  assert.ok(revealed > 0)
  await expect(map).toHaveAttribute('viewBox', view)
  await focus.hover()
  await expect(line).toHaveCount(0)
  await expect(background).toHaveCSS('opacity', '1')
  await expect(ends).toHaveCount(0)
  await expect(map.locator('[data-endpoint-only]:visible')).toHaveCount(0)
  await expect(captions).toHaveText(['← satisfies', '← implements', '← verifies'])
  await page.keyboard.press('Escape')
  await expect(page.locator('.ds-flow-headings')).toHaveCount(0)
  const example = await ask('Trace payment captures')
  assert.equal(example.graphTrace.example, true)
  assert.ok(example.graphTrace.path.some((s) => s.relation === 'passedTest'))
  assert.ok(example.graphTrace.path.some((s) => s.relation === 'rollsOut'))
  await page.goto(base + '?role=em#/knowledge')
  await expect(point('REQ-42')).toBeVisible()
  await expect(point('Payments QA 101')).toHaveCount(0)
  const live = await ask('REQ-42')
  assert.equal(live.graphTrace.example, undefined)
  assert.ok(live.graphTrace.path.some((s) => s.relation === 'rollsOut'))
  assert.equal(live.knowledge[0].quote, claim.quote)
  enabled = false
  await page.reload()
  await expect(point('REQ-42')).toBeVisible()
  const without = await ask('REQ-42')
  assert.ok(!without.graphTrace.path.some((s) => s.relation === 'rollsOut'))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
