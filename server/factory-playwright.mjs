// One private context per Testing attempt. Never import or execute Node code from the candidate.
import { chromium, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { lstat, realpath, rename } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { text } from 'node:stream/consumers'
import { setTimeout as pause } from 'node:timers/promises'

const origin = 'https://factory.invalid'
const extensions = new Set(
  '.html .css .js .mjs .json .svg .webp .png .ico .jpeg .jpg .gif .avif .woff .woff2 .ttf'.split(' '),
)
const policy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "form-action 'self'",
  "base-uri 'self'",
].join('; ')

// Span serves only synthetic, read-only workspace data in both modes.
// No candidate server, cookies or pass-through to an API.
function fixture(path, example) {
  const base = example ? '/api/v1/workspaces/ic-example' : '/api/v1/workspaces/ic'
  if (example && (path === base + '/agent-chats' || path === base + '/ownership-changes')) return []
  if (path === base) return { revision: 1, data: { items: [], descriptions: {}, readAt: 0 } }
  if (path === base + '/factory')
    return { version: 1, repositories: [], runs: [], queue: [], runLimit: 4, profiles: {} }
}

async function serve(route, root, span, example) {
  try {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET' || url.origin !== origin) return route.abort()
    const json = span && fixture(url.pathname, example)
    if (json) return route.fulfill({ json, headers: { ETag: '"1"' } })
    const path = decodeURIComponent(url.pathname).slice(1)
    if (!extensions.has(extname(path))) return route.abort()
    let file = root
    for (const part of path.split('/')) {
      if (!part || part.startsWith('.') || part.includes('\\') || part === 'node_modules')
        return route.abort()
      file = join(file, part)
      if ((await lstat(file)).isSymbolicLink()) return route.abort()
    }
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 12 * 1024 * 1024) return route.abort()
    await route.fulfill({ path: file, headers: { 'Content-Security-Policy': policy } })
  } catch {
    await route.abort().catch(() => {})
  }
}

// Playwright visibility alone permits a match far outside the video frame.
// For text, measure the actual words even when the selector is a whole panel.
function inFrame(element, { text, scroll }) {
  const painted = (node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  if (!painted(element)) return false
  let subject = element
  let boxes = () => [subject.getBoundingClientRect()]
  let owns = (hit) => subject.contains(hit)
  if (text) {
    const compact = (s) => s.replace(/[\s\u200b\u00ad]+/g, '')
    const needle = compact(text)
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const parts = []
    let joined = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!painted(node.parentElement)) continue
      const str = compact(node.data)
      if (!str) continue
      parts.push({ node, offset: joined.length })
      joined += str
    }
    const start = joined.indexOf(needle)
    if (start < 0 || !needle) return false
    const range = document.createRange()
    const point = (i) => {
      const { node, offset } = parts.findLast((p) => p.offset <= i)
      let pos = offset
      for (let j = 0; j < node.length; j++) if (compact(node.data[j]) && pos++ === i) return [node, j]
    }
    range.setStart(...point(start))
    const [last, index] = point(start + needle.length - 1)
    range.setEnd(last, index + 1)
    subject = range.startContainer.parentElement
    owns = (hit) => element.contains(hit) && range.intersectsNode(hit)
    boxes = () => [...range.getClientRects()].filter((r) => r.width && r.height)
  }
  const visible = () => {
    const rects = boxes()
    return (
      rects.length > 0 &&
      rects.every((r) => {
        const left = Math.max(0, r.left),
          right = Math.min(innerWidth, r.right)
        const top = Math.max(0, r.top),
          bottom = Math.min(innerHeight, r.bottom)
        if (right <= left || bottom <= top) return false
        const fraction = text ? 1 : 0.5
        if (
          right - left < Math.min(r.width, innerWidth) * fraction - 1 ||
          bottom - top < Math.min(r.height, innerHeight) * fraction - 1
        )
          return false
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
        return hit && owns(hit)
      })
    )
  }
  if (visible()) return true
  if (!scroll) return false
  subject.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  // A single text node can itself span many screens.
  if (text && !visible()) {
    for (let node = subject; node && !visible(); node = node.parentElement) {
      if (node.scrollHeight <= node.clientHeight || !boxes().length) continue
      const y = node === document.scrollingElement ? 0 : node.getBoundingClientRect().top
      node.scrollBy({ top: boxes()[0].top - y - node.clientHeight / 2, behavior: 'instant' })
    }
  }
  return visible()
}

async function showAssertion(page, step) {
  const target = page.locator('css=' + step.selector)
  const text = step.action === 'expect_text' ? step.value : null
  await expect
    .poll(
      async () => {
        if (!(await target.evaluate(inFrame, { text, scroll: true }))) return false
        await pause(400)
        return target.evaluate(inFrame, { text, scroll: false })
      },
      { timeout: 3000 },
    )
    .toBe(true)
}

async function perform(page, { action, selector, value }) {
  const target = page.locator('css=' + selector)
  switch (action) {
    case 'click':
      return target.click()
    case 'fill':
      return target.fill(value)
    case 'press':
      return target.press(value)
    case 'expect_text':
      await expect(target).toBeVisible()
      return expect(target).toContainText(value, { useInnerText: true })
    case 'expect_visible':
      return expect(target).toBeVisible()
    case 'expect_disabled':
    case 'expect_enabled':
      await expect(target).toBeVisible()
      return action === 'expect_disabled' ? expect(target).toBeDisabled() : expect(target).toBeEnabled()
    case 'expect_value': {
      await expect(target).toBeVisible()
      // Classify matcher misuse before attempting an assertion. Never expose DOM
      // text, actual values or state to the correction policy.
      const kind = await target.evaluate((element) => {
        if (element.localName === 'button') return 'button'
        if (element.localName === 'output') return 'output'
        return null
      })
      if (kind) return kind
      return expect(target).toHaveValue(value)
    }
    default:
      throw Error('Invalid step')
  }
}

async function run(browser, root, plan, theme, span) {
  const viewport = plan.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 }
  const context = await browser.newContext({
    viewport,
    colorScheme: theme ?? 'light',
    recordVideo: { dir: process.cwd(), size: viewport },
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
    permissions: [],
  })
  if (span && theme)
    await context.addInitScript((value) => localStorage.setItem('span.theme.v1', value), theme)
  const example = span && plan.entry === 'index.html' && plan.spanExample === true
  await context.route('**/*', (route) => serve(route, root, span, example))
  await context.routeWebSocket('**/*', (socket) => socket.close())
  const page = await context.newPage()
  const video = page.video()
  page.setDefaultTimeout(4000)
  let interrupted = false
  let assertionFailed = false
  let incompatible
  let completed = 0
  context.on('page', (popup) => {
    interrupted = true
    void popup.close().catch(() => {})
  })
  page.on('crash', () => (interrupted = true))
  try {
    const route =
      span && plan.entry === 'index.html' ? '?role=ic' + (example ? '&example' : '') + '#/factory' : ''
    await page.goto(origin + '/' + plan.entry + route, { waitUntil: 'load', timeout: 8000 })
    await pause(600)
    for (const step of plan.steps) {
      if (interrupted) break
      const result = await perform(page, step)
      if (step.action === 'expect_value' && result) {
        incompatible = result
        break
      }
      if (step.action.startsWith('expect_')) await showAssertion(page, step)
      else await pause(500)
      completed++
    }
  } catch (error) {
    assertionFailed = Boolean(error.matcherResult)
    // Omit exception text, page content and form values from persisted activity.
    if (page.isClosed() || !page.url().startsWith(origin + '/')) interrupted = true
  } finally {
    await pause(750)
    await context.close()
    await rename(await video.path(), 'test.webm')
  }
  const total = plan.steps.length
  if (completed === total && !interrupted) return { passed: true, completed, total }
  const action = plan.steps[completed]?.action
  if (incompatible && !interrupted)
    return {
      passed: false,
      completed,
      total,
      failure: 'invalid_assertion',
      failedStep: completed + 1,
      action,
      target: incompatible,
    }
  const failure = !interrupted && assertionFailed ? 'assertion' : 'preview'
  return { passed: false, completed, total, failure, failedStep: completed + 1, action }
}

const { root, plan, theme, span } = JSON.parse(await text(process.stdin))
const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
const browser = await chromium.launch({
  executablePath: existsSync(chromium.executablePath()) || !existsSync(brave) ? undefined : brave,
  chromiumSandbox: true,
  args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-background-networking'],
})
try {
  process.stdout.write(JSON.stringify(await run(browser, await realpath(root), plan, theme, span)))
} finally {
  await browser.close()
}
