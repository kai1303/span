import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { query } from '../server/clickhouse.ts'
import { draftItem } from '../src/workspace.ts'
import { checkComposer } from './composer-browser.mjs'
import { isolatedWorkspace } from './rest-fixture.mjs'

const api = 'http://127.0.0.1:5188'
const root = '/api/v1/workspaces/ic/tech-blogs'
const endpoint = api + root
const names = ['Netflix', 'Uber', 'Meta', 'Airbnb', 'Stripe']
const id = randomUUID()
const titles = [
  'How we move data without downtime',
  'Finding the right balance in a distributed system',
  'Scaling a build cache across regions',
  'Building a faster search index',
  'Inside the payments data plane',
]
const sources = names.map((name) => ({ name, enabled: true, checked: Date.now(), failed: false }))
const posts = Object.fromEntries(
  Array.from({ length: 60 }, (_, i) => [
    i ? randomUUID() : id,
    {
      title: titles[i % 5],
      source: names[i % 5],
      minutes: i + 3,
      preview: {
        text: 'A live migration needs a way to compare results before switching traffic.',
        image: 'https://engineering.fb.com/diagram.png',
      },
      saved: false,
      published: Date.now() - 86400000 * i,
      excerpt: false,
      url: 'https://example.org/' + i,
    },
  ]),
)
// An older local library may still contain a read flag. The API must ignore it.
posts[id].read = true
const content = [
  {
    tag: 'p',
    children: [
      'A live migration needs a way to compare results before switching traffic. We tested each change against a copy of the production workload.',
    ],
  },
  { tag: 'h2', children: ['Comparing two paths'] },
  { tag: 'pre', language: 'javascript', code: 'const ready = checks.every(check => check.passed)' },
  { tag: 'img', src: 'https://engineering.fb.com/diagram.png', alt: 'Migration plan' },
  ...Array.from({ length: 68 }, () => ({
    tag: 'p',
    children: [
      'The old and new paths receive the same events in the same order. We record mismatches and check how long it takes each replica to catch up.',
    ],
  })),
]
content.splice(14, 0, { tag: 'h3', children: ['Checking ', { tag: 'strong', children: ['replicas'] }] })
content.splice(28, 0, { tag: 'h2', children: ['Comparing two paths'] })
content.push({ tag: 'h3', children: ['Results'] }, { tag: 'h3', children: ['Credits'] })
const detail = '/articles/' + id
const headers = { 'Content-Type': 'application/json', 'If-Match': '"0"' }
const timings = new Map()
async function measure(path, method = 'GET', body) {
  const start = performance.now()
  const r = await fetch(endpoint + path, { method, headers, body: JSON.stringify(body) })
  const text = await r.text()
  const ms = performance.now() - start
  assert.equal(r.status, method === 'GET' ? 200 : method === 'POST' ? 202 : 204, text.slice(0, 120))
  assert.equal(r.headers.get('etag'), '"0"')
  const label = method + ' ' + path.replace(id, '{id}')
  if (!timings.has(label)) timings.set(label, [])
  timings.get(label).push(ms)
}
await isolatedWorkspace(async (restart, db) => {
  // EM and the shared reader have independent revisions.
  const task = await fetch(api + '/api/v1/workspaces/personal/tasks', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...draftItem('issue'), id: 'em-task', title: 'Plan launch' }),
  })
  assert.equal(task.status, 201)
  assert.equal(task.headers.get('etag'), '"1"')
  const rows = [
    ['', JSON.stringify([1, { sources, posts }])],
    ...Object.keys(posts).map((key, i) => [key, JSON.stringify(i === 1 ? [content[0]] : content)]),
  ]
  await query(
    'INSERT INTO ' + db + '_ic.sync_log FORMAT JSONEachRow',
    rows
      .map(([key, payload]) => JSON.stringify({ stream: 'reading/tech-blogs', key, payload, version: 1 }))
      .join('\n'),
  )
  for (const name of ['personal', 'example', 'ic-example'])
    assert.equal((await fetch(endpoint.replace('/ic/', '/' + name + '/'))).status, 404)
  const index = await (await fetch(endpoint)).json()
  assert.equal('read' in index.posts[id], false)
  assert.equal(
    (await fetch(endpoint + detail, { method: 'PATCH', headers, body: '{"read":true}' })).status,
    422,
  )
  for (const [extra, status] of [
    [{}, 428],
    [{ 'If-Match': '"44"' }, 412],
    [headers, 422],
  ]) {
    assert.equal(
      (
        await fetch(endpoint + detail, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...extra },
          body: '{"url":"https://example.org"}',
        })
      ).status,
      status,
    )
  }
  for (let i = 0; i < 20; i++) {
    await measure('')
    await measure(detail)
    await measure(detail, 'PATCH', { saved: i % 2 === 0 })
    await measure('/sources/Netflix', 'PATCH', { enabled: i % 2 === 1 })
    await measure('/runs', 'POST', {})
  }
  for (const [label, times] of timings) {
    times.sort((a, b) => a - b)
    console.log(
      label,
      'p50 / p95 / max (ms)',
      [9, 18, 19].map((i) => times[i].toFixed(1)),
      'misses',
      times.filter((n) => n >= 200).length,
    )
  }
  const server = await preview({
    preview: {
      port: 5295,
      strictPort: true,
      host: '127.0.0.1',
      proxy: { '/api': { target: api, changeOrigin: true, headers: { Origin: api } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    reducedMotion: 'no-preference',
  })
  const errors = []
  const edits = []
  page.on('request', (req) => {
    if (req.method() === 'PATCH' && req.url().includes(root + '/articles/')) edits.push(req.postDataJSON())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('**/agents/*/models', (route) =>
    route.fulfill({
      json: route.request().url().includes('/codex/')
        ? [
            { id: 'fixture', label: 'Fixture', default: true },
            { id: 'fixture-small', label: 'Fixture Small', default: false },
          ]
        : [{ id: 'sonnet', label: 'Sonnet', default: false }],
    }),
  )
  await page.route('**/agents', (route) =>
    route.fulfill({
      json: [
        { id: 'codex', installed: true, connected: true, tools: true },
        { id: 'claude', installed: true, connected: true, tools: false },
        { id: 'gemini', installed: true, connected: false, tools: false },
        { id: 'opencode', installed: false, connected: false, tools: false },
      ],
    }),
  )
  await page.route('https://**/*', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="76"><rect width="100%" height="100%" fill="#ddd"/><text x="100" y="44">Primary → Replica → Consistency check</text></svg>',
    }),
  )
  const shot = async (name) => {
    if (process.env.SPAN_QA_DIR)
      await page.screenshot({ path: process.env.SPAN_QA_DIR + '/' + name + '.png' })
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const offset = (heading) =>
    heading.evaluate((el) =>
      Math.round(el.getBoundingClientRect().top - el.closest('.blog-scroll').getBoundingClientRect().top),
    )
  try {
    await page.addInitScript(() => {
      if (window !== window.top) return
      localStorage.setItem('span.ic.integration-guide.v1', 'done')
      localStorage.setItem('span.em.integration-guide.v1', 'done')
    })
    const runs = []
    page.on('request', (req) => {
      if (req.url().endsWith(root + '/runs')) runs.push(req.method())
    })
    const emptyLibrary = (route) =>
      route.fulfill({ json: { sources, posts: {}, version: 0, syncing: false } })
    const home = page.locator('.eh-blogs')
    const site = 'http://127.0.0.1:5295/'
    await page.goto(site + '?example&role=em#/home')
    await expect(page.locator('.mg-home')).toBeVisible()
    await expect(home).toHaveCount(0)
    await page.goto(site + '?example&role=em#/blogs')
    await expect(page.getByRole('link', { name: 'Open Tech blogs' })).toHaveAttribute(
      'href',
      '/?role=em#/blogs',
    )
    await expect(page.locator('.blog-row')).toHaveCount(0)
    for (const role of ['em', 'ic']) {
      const reader = site + '?role=' + role + '#/blogs'
      const url = site + '?role=' + role + '#/home'
      await page.route('**' + root, emptyLibrary)
      await page.goto(url)
      await expect(home).toContainText('Open Tech blogs to sync')
      assert.deepEqual(runs, [])
      await page.unroute('**' + root, emptyLibrary)
      await page.reload()
      const latest = home.getByRole('link')
      await expect(latest).toHaveCount(3)
      await expect(home.locator('.eh-headline')).toHaveText(titles.slice(0, 3))
      await expect(latest.first()).toContainText('Netflix · 3 min read')
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 720 })
        await home.scrollIntoViewIfNeeded()
        await expect(latest.last()).toBeInViewport({ ratio: 1 })
        assert.ok(await home.evaluate((el) => el.scrollWidth <= el.clientWidth))
        const first = await latest.first().boundingBox()
        const last = await latest.last().boundingBox()
        if (width === 1280) assert.equal(first.y, last.y)
        else assert.ok(first.y < last.y)
        await shot(role + '-home-blogs-' + width)
      }
      // Home already loaded the index. Opening the reader must not wait for its refresh.
      const refresh = Promise.withResolvers()
      await page.route(
        '**' + root,
        async (route) => {
          await refresh.promise
          await route.continue()
        },
        { times: 1 },
      )
      const refreshed = page.waitForResponse((response) => response.url().endsWith(root))
      try {
        await latest.first().press('Enter')
        await expect(page).toHaveURL(reader + '?article=' + id)
        await expect(page.locator('.blog-page h1')).toHaveText(titles[0])
        await expect(page.locator('.blog-prose')).toContainText('production workload')
        await expect(page.locator('.blog-scroll')).toBeFocused()
      } finally {
        refresh.resolve()
      }
      await refreshed
      await expect(page.locator('.blog-reader')).toHaveCSS('opacity', '1')
      if (role === 'em') {
        await shot('em-reader-mobile')
        await page.reload()
        await expect(page.locator('.blog-prose')).toContainText('production workload')
        await button('Save').click()
        await expect(button('Saved')).toBeVisible()
        await button('Saved').click()
        await expect(button('Save')).toBeVisible()
        assert.deepEqual(edits.splice(0), [{ saved: true }, { saved: false }])
      }
      await page.goBack()
      await expect(page).toHaveURL(url)
      await page.setViewportSize({ width: 1280, height: 720 })
      await latest.first().click()
      await expect(page.locator('.blog-page h1')).toHaveText(titles[0])
      await expect(page.locator('.blog-contents')).toHaveCSS('opacity', '1')
      await shot(role + '-home-reader')
      await page.goBack()
      await expect(page).toHaveURL(url)
      await home.getByRole('button', { name: /Tech blogs/ }).click()
      await expect(page).toHaveURL(reader)
      await expect(page.locator('.blog-row')).toHaveCount(60)
      const workspace = page.getByRole('navigation').getByRole('group', { name: 'Workspace', exact: true })
      await expect(workspace.locator('a[href="#/knowledge"] + a[href="#/blogs"]')).toHaveAttribute(
        'aria-current',
        'page',
      )
      // Hold the body until the title is visible to catch a late outline shifting the column.
      const release = Promise.withResolvers()
      await page.route(
        '**' + root + detail,
        async (route) => {
          await release.promise
          await route.continue()
        },
        { times: 1 },
      )
      const firstEntry = page.locator('.blog-entry').first()
      const heading = page.locator('.blog-page h1')
      const left = () => heading.evaluate((el) => el.getBoundingClientRect().left)
      await firstEntry.press('Enter')
      const loadingLeft = await left().finally(release.resolve)
      await expect(page.locator('.blog-contents')).toHaveCSS('opacity', '1')
      assert.equal(await left(), loadingLeft)
      await expect(page.locator('.blog-scroll')).toBeFocused()
      await button('Back to articles').click()
      await expect(firstEntry).toBeFocused()
      await expect(page.locator('.blog-feed')).toHaveCSS('opacity', '1')
      if (role === 'em') {
        await shot('em-feed')
        await page.getByRole('link', { name: 'Browse Reliability', exact: true }).first().click()
        await expect(page).toHaveURL(reader + '?topic=Reliability')
        await page.locator('.blog-entry').first().click()
        await expect(page).toHaveURL(reader + '?article=' + id)
        await expect(page.locator('.blog-prose')).toContainText('production workload')
        await shot('em-reader')
        const emAnswers = []
        const reply = (route) => {
          emAnswers.push(route.request())
          return route.fulfill({
            contentType: 'application/x-ndjson',
            body: '{"text":"EM article reply"}\n{"done":true}\n',
          })
        }
        await page.route('**/answers', reply)
        const section = button('Checking replicas')
        await section.click()
        await expect(section).toHaveAttribute('aria-current', 'location')
        await expect.poll(() => offset(page.locator('.blog-prose h3').first())).toBe(24)
        await page.keyboard.press('Control+j')
        await expect(page.locator('.cp-compose .cp-attachment')).toContainText(titles[0])
        await expect(button('Summarize this article')).toBeVisible()
        await button('Explain this section').hover()
        await shot('em-article-prompts')
        await button('Explain this section').click()
        await button('Send message').click()
        await expect(page.getByRole('log')).toContainText('EM article reply')
        assert.equal(emAnswers.length, 1)
        assert.equal(new URL(emAnswers[0].url()).pathname, '/api/v1/workspaces/personal/answers')
        const { context } = emAnswers[0].postDataJSON()
        assert.equal(context.currentView.role, 'em')
        assert.equal(context.selection, titles[0])
        assert.equal(context.summary.currentSection, 'Checking replicas')
        assert.match(context.summary.visibleExcerpt, /mismatches/)
        assert.deepEqual(context.records, [])
        assert.doesNotMatch(JSON.stringify(context), /Plan launch/)
        await button('Close chat').click()
        await page.unroute('**/answers', reply)
        await button('Top of article').click()
        await expect.poll(() => page.locator('.blog-scroll').evaluate((el) => el.scrollTop)).toBe(0)
        await page.locator('.blog-next-link').click()
        await expect(page).toHaveURL(reader + '?article=' + Object.keys(posts)[5])
        await button('Back to articles').click()
        await expect(page).toHaveURL(reader + '?topic=Reliability')
        await expect(page.locator('.blog-row')).toHaveCount(12)
      }
    }
    const rows = page.locator('.blog-row')
    const entries = page.locator('.blog-entry')
    const list = page.locator('.blog-rows')
    const scroll = () => list.evaluate((el) => el.scrollTop)
    await expect(rows).toHaveCount(60)
    await expect(page.locator('.blog-prose')).toHaveCount(0)
    for (const label of ['Latest', 'Unread', 'Saved']) await expect(tab(label)).toHaveCount(0)
    await expect(page.locator('.blog-summary').first()).toContainText('live migration')
    await expect(page.locator('.blog-cover').first()).toBeVisible()
    const logo = (scope, name) => page.locator(scope + ' img[data-publisher="' + name + '"]')
    for (const name of names) {
      const mark = logo('.blog-row', name).first()
      await expect(mark).toHaveAttribute('src', /^data:image\/svg\+xml,/)
      await expect.poll(() => mark.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
    }
    await shot('desktop')
    const topic = page.getByRole('link', { name: 'Browse Reliability', exact: true })
    await expect(topic).toHaveCount(12)
    await topic.first().click()
    await expect(rows).toHaveCount(12)
    await expect(page).toHaveURL(/blogs[?]topic=Reliability$/)
    await entries.first().click()
    await expect(page.locator('.blog-page .blog-topics')).toHaveText('Reliability')
    await button('Back to articles').click()
    await expect(rows).toHaveCount(12)
    await page.getByRole('link', { name: 'Clear topic Reliability' }).click()
    await expect(rows).toHaveCount(60)
    await expect(page.locator('nav a[href="#/factory"]')).toBeInViewport({ ratio: 1 })
    await tab('Grid').click()
    await expect(page.locator('.blog-feed')).toHaveAttribute('data-layout', 'Grid')
    await expect(topic.first()).toBeVisible()
    await shot('grid')
    await tab('Compact').click()
    await expect(topic.first()).toBeVisible()
    await expect(page.locator('.blog-summary, .blog-cover')).toHaveCount(0)
    await shot('compact')
    await tab('Feed').click()
    await tab('Uber').click()
    await expect(rows).toHaveCount(12)
    await expect(logo('.blog-row', 'Uber')).toHaveCount(12)
    await entries.nth(7).scrollIntoViewIfNeeded()
    const before = await scroll()
    assert.ok(before > 0)
    await entries.nth(7).click()
    await expect(logo('.blog-byline', 'Uber')).toBeVisible()
    await page.locator('.blog-next-link').click()
    await expect(page).toHaveURL(new RegExp('article=' + Object.keys(posts)[41] + '$'))
    await expect(logo('.blog-byline', 'Uber')).toBeVisible()
    await page.getByRole('button', { name: /^Previous / }).click()
    await expect(page).toHaveURL(new RegExp('article=' + Object.keys(posts)[36] + '$'))
    await page.goBack()
    await expect(rows).toHaveCount(12)
    await expect(tab('Uber')).toHaveAttribute('aria-selected', 'true')
    await expect.poll(scroll).toBe(before)
    await tab('All sources').click()
    const search = page.getByRole('searchbox', { name: 'Search articles' })
    await search.fill('stripe')
    await expect(page.locator('.blog-row')).toHaveCount(12)
    await search.clear()
    await button('Reading time, Any length').click()
    await page.getByRole('option', { name: 'Under 5 min' }).click()
    await expect(page.locator('.blog-row')).toHaveCount(2)
    await button('Reading time, Under 5 min').click()
    await page.getByRole('option', { name: 'Any length' }).click()
    await entries.first().click()
    await expect(page).toHaveURL(new RegExp('#/blogs[?]article=' + id + '$'))
    await expect(page.locator('.blog-prose')).toContainText('production workload')
    await expect(list).toHaveCount(0)
    await expect(logo('.blog-byline', 'Netflix')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Mark (read|unread)$/ })).toHaveCount(0)
    assert.deepEqual(edits, [])
    const outline = page.getByRole('complementary', { name: 'Table of contents' })
    const contentsButton = button('Table of contents')
    const articleScroll = page.locator('.blog-scroll')
    await expect(outline).toBeVisible()
    await expect(contentsButton).toBeHidden()
    await expect(outline.getByRole('button')).toHaveText([
      'Top of article',
      'Comparing two paths',
      'Checking replicas',
      'Comparing two paths',
      'Results',
      'Credits',
    ])
    await shot('reader')
    const subsection = outline.getByRole('button', { name: 'Checking replicas' })
    await articleScroll.evaluate((el) => {
      el.dataset.steps = '0'
      el.addEventListener('scroll', () => {
        el.dataset.steps = String(Number(el.dataset.steps) + 1)
      })
    })
    await subsection.click()
    await expect(subsection).toHaveAttribute('aria-current', 'location')
    await expect(page.locator('.blog-prose h3').first()).toBeFocused()
    await expect(page.locator('.blog-prose h3').first()).toBeInViewport()
    await expect.poll(() => offset(page.locator('.blog-prose h3').first())).toBe(24)
    assert.ok(Number(await articleScroll.getAttribute('data-steps')) > 1)
    await outline.getByRole('button', { name: 'Comparing two paths' }).last().click()
    await expect(page.locator('.blog-prose h2').last()).toBeFocused()
    await articleScroll.evaluate((el) => {
      el.dispatchEvent(new WheelEvent('wheel'))
      el.scrollTop = el.scrollHeight
    })
    await expect(outline.getByRole('button').last()).toHaveAttribute('aria-current', 'location')
    await button('Results').click()
    await expect(button('Results')).toHaveAttribute('aria-current', 'location')
    await expect(page.getByRole('heading', { name: 'Results' })).toBeFocused()
    await button('Credits').click()
    await expect(button('Credits')).toHaveAttribute('aria-current', 'location')
    await button('Top of article').click()
    await expect.poll(() => articleScroll.evaluate((el) => el.scrollTop)).toBe(0)
    await expect(button('Top of article')).toHaveAttribute('aria-current', 'location')
    await button('Expand Migration plan').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await button('Save').click()
    await expect(button('Saved')).toBeVisible()
    assert.deepEqual(edits, [{ saved: true }])
    await expect(button('Reader settings')).toHaveCount(0)
    await expect(page.locator('.blog-prose')).toHaveCSS('font-size', '18px')
    await page.evaluate(() => localStorage.setItem('span.ic.blogs.style', JSON.stringify({ size: '20' })))
    await button('Focus mode').click()
    await expect(page.locator('nav')).toBeHidden()
    await expect(outline).toBeHidden()
    await contentsButton.click()
    await expect(page.getByRole('dialog', { name: 'Table of contents' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(button('Exit focus mode')).toBeVisible()
    await shot('focus')
    await page.keyboard.press('Escape')
    await expect(page.locator('nav')).toBeVisible()
    const moving = page.locator('.blog-reader[data-transitioning]')
    await expect(moving).toHaveCount(0)
    await page.setViewportSize({ width: 944, height: 854 })
    const paragraph = page.locator('.blog-prose p').nth(12)
    await paragraph.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    const originalOffset = await offset(paragraph)
    await page.evaluate(() => {
      const main = document.querySelector('main.pane')
      new ResizeObserver(() => {
        const left = main.getBoundingClientRect().left
        if (left > 8 && left < 224) main.dataset.sliding = 'true'
      }).observe(main)
    })
    await button('Focus mode').click()
    await expect(page.locator('nav')).toBeHidden()
    await expect(page.locator('main.pane')).toHaveAttribute('data-sliding', 'true')
    assert.ok(Math.abs((await offset(paragraph)) - originalOffset) <= 1)
    await button('Exit focus mode').click()
    await expect(moving).toHaveCount(0)
    await expect(page.locator('nav')).toBeVisible()
    assert.ok(Math.abs((await offset(paragraph)) - originalOffset) <= 1)
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.locator('.blog-scroll').evaluate((el) => (el.scrollTop = 370))
    await expect.poll(() => page.locator('.blog-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(350)
    await page.waitForFunction(
      (key) => Number(localStorage.getItem(key)) > 350,
      'span.ic.blogs.position.' + id,
    )
    await restart()
    await page.reload()
    await expect(page.locator('.blog-prose')).toHaveCSS('font-size', '20px')
    await expect.poll(() => page.locator('.blog-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(350)
    await expect(button('Saved')).toBeVisible()
    await button('Back to articles').click()
    await expect(rows).toHaveCount(60)
    await button('Sources').click()
    await expect(page.locator('.blog-source .blog-logo')).toHaveCount(5)
    await shot('sources')
    const toggle = page.getByRole('switch', { name: 'Netflix' })
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect(page.locator('.blog-row')).toHaveCount(48)
    await button('Sources').click()
    await toggle.click()
    await expect(toggle).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(rows).toHaveCount(60)
    await expect(rows.first().locator('.blog-bookmark')).toHaveAttribute('aria-pressed', 'true')
    await page.setViewportSize({ width: 390, height: 740 })
    await button('Publication, All sources').click()
    await expect(page.locator('[role=option] .blog-logo')).toHaveCount(5)
    await page.keyboard.press('Escape')
    await shot('mobile')
    await entries.first().click()
    await expect(button('Back to articles')).toBeVisible()
    await expect(logo('.blog-byline', 'Netflix')).toBeVisible()
    await shot('mobile-article')
    await expect(outline).toBeHidden()
    await contentsButton.click()
    await expect(page.getByRole('dialog', { name: 'Table of contents' })).toHaveCSS('opacity', '1')
    await shot('mobile-contents')
    await button('Checking replicas').click()
    await expect(page.getByRole('dialog', { name: 'Table of contents' })).toBeHidden()
    await expect(page.locator('.blog-prose h3').first()).toBeFocused()
    await expect(page.locator('.blog-prose h3').first()).toBeInViewport()
    await contentsButton.click()
    await expect(button('Checking replicas')).toHaveAttribute('aria-current', 'location')
    await page.keyboard.press('Escape')
    await page.locator('.blog-next-link').click()
    await expect(page.locator('.blog-prose')).toHaveText(content[0].children[0])
    await expect(page.locator('.blog-contents-trigger, .blog-contents')).toHaveCount(0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await button('Back to articles').click()
    await expect(list).toBeVisible()
    await page.goto('http://127.0.0.1:5295/?role=ic#/blogs?article=' + id)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await expect(page.locator('.blog-prose')).toBeVisible()
    assert.equal(
      await page
        .locator('.blog-reader, .blog-reading, .blog-prose, .blog-contents')
        .evaluateAll((elements) =>
          elements.some((el) => el.getAnimations().length || getComputedStyle(el).transform !== 'none'),
        ),
      false,
    )
    await contentsButton.click()
    await button('Top of article').click()
    assert.equal(await articleScroll.evaluate((el) => el.scrollTop), 0)
    await contentsButton.click()
    await button('Checking replicas').click()
    assert.equal(await offset(page.locator('.blog-prose h3').first()), 24)
    await topic.click()
    await expect(list).toBeVisible()
    await expect(rows).toHaveCount(12)
    await page.getByRole('link', { name: 'Clear topic Reliability' }).click()
    await expect(rows).toHaveCount(60)
    await page.goto('http://127.0.0.1:5295/?role=ic#/blogs?article=missing')
    await expect(page.getByText('This article isn’t in your library.', { exact: false })).toBeVisible()
    await button('Back to articles').click()
    await expect(list).toBeVisible()
    // Inspect the real composer payload without contacting an agent provider.
    const requests = []
    const background = Promise.withResolvers()
    await page.route('**/answers', async (route) => {
      requests.push(route.request().postDataJSON())
      if (requests.length === 3) await background.promise
      const diagrams = [
        '\n\n```mermaid\nflowchart LR\n Source --> Queue --> Processor --> Archive\n Processor --> Index\n```',
        '\n\n```mermaid\ninvalid diagram syntax\n```',
        '\n\n```mermaid\nunfinished diagram',
      ]
      return route.fulfill({
        contentType: 'application/x-ndjson',
        body:
          JSON.stringify({ text: 'Test reply ' + requests.length + diagrams[requests.length - 1] }) +
          '\n{"done":true}\n',
      })
    })
    await page.setViewportSize({ width: 1366, height: 900 })
    await entries.first().click()
    await subsection.click()
    await button('Focus mode').click()
    assert.equal(await moving.count(), 0)
    await expect(page.locator('nav')).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(page.locator('nav')).toBeVisible()
    await page.keyboard.press('Control+j')
    const attachment = page.locator('.cp-compose .cp-attachment')
    await expect(attachment).toContainText(titles[0])
    await expect(button('Explain this section')).toBeVisible()
    await shot('article-prompts')
    const field = page.getByRole('textbox', { name: 'Message', exact: true })
    await button('Remove context').click()
    await expect(button('Visualize architecture')).toHaveCount(0)
    await button('Toggle page context').click()
    for (const [label, draft] of [
      ['Visualize architecture', /Mermaid architecture diagram/],
      ['Compare trade-offs', /benefits, costs and risks/],
      ['Explain with a diagram', /Mermaid flowchart/],
    ]) {
      await expect(button(label)).toBeInViewport({ ratio: 1 })
      await button(label).click()
      await expect(field).toContainText(draft)
      await expect(attachment).toContainText(titles[0])
      assert.equal(requests.length, 0)
      if (label !== 'Explain with a diagram') await field.fill('')
    }
    const ask = async (question = 'Explain what I am reading.') => {
      const before = requests.length
      if (question) await field.fill(question)
      await button('Send message').click()
      await expect(page.getByRole('log')).toContainText('Test reply ' + (before + 1))
      return requests[before]
    }
    const first = await ask(null)
    assert.match(first.question, /visible excerpt/)
    assert.equal(first.context.selection, titles[0])
    assert.equal(first.context.summary.publisher, 'Netflix')
    assert.equal(first.context.summary.currentSection, 'Checking replicas')
    assert.match(first.context.summary.visibleExcerpt, /mismatches/)
    assert.equal(first.context.partial, true)
    assert.deepEqual(first.context.records, [])
    assert.ok(JSON.stringify(first.context).length <= 10500)
    await expect(button('Expand diagram')).toBeVisible({ timeout: 12000 })
    const log = page.getByRole('log')
    await expect(log).not.toContainText(/Diagram source|flowchart LR/)
    await page.reload()
    await expect(button('Expand diagram')).toBeVisible({ timeout: 12000 })
    await expect(log).toContainText(first.question)
    await expect(attachment).toContainText(titles[0])
    assert.equal(requests.length, 1)
    await page.evaluate(
      (path) => {
        location.hash = path
      },
      '/blogs?article=' + Object.keys(posts)[1],
    )
    await expect(attachment).toContainText(titles[1])
    const second = await ask()
    assert.equal(second.context.summary.text, content[0].children[0])
    assert.deepEqual(second.history, [])
    await expect(log).toContainText('Couldn’t display this diagram.')
    await expect(log).not.toContainText('invalid diagram syntax')
    await button('Remove context').click()
    await page.reload()
    await expect(log).toContainText('Test reply 2')
    await expect(button('Toggle page context')).toHaveAttribute('aria-pressed', 'false')
    await field.fill('Explain what I am reading.')
    await button('Send message').click()
    await expect.poll(() => requests.length).toBe(3)
    const detached = requests[2]
    assert.equal(detached.context, undefined)
    assert.equal(detached.history, undefined)
    await button('Minimize chat').click()
    const saved = page.waitForResponse(
      (r) => r.url().includes('/turns/') && r.request().postDataJSON()?.unread && r.status() === 204,
    )
    background.resolve()
    await saved
    const badge = page.locator('.cp-dock .cp-unread')
    await expect(badge).toBeVisible()
    await page.reload()
    await expect(badge).toBeVisible()
    await button('Chat history').click()
    const history = page.getByRole('dialog', { name: 'Chat history' })
    const unread = history.getByRole('button', { name: /^Unread, Use the visible excerpt/ })
    await expect(unread).toHaveAttribute('data-unread', 'true')
    await expect(unread).not.toContainText('Unread')
    await expect(unread.locator('.clip')).toHaveCSS('font-weight', '600')
    assert.equal(
      await unread.evaluate((row) => getComputedStyle(row, '::after').backgroundColor),
      'rgb(88, 159, 255)',
    )
    await shot('agent-unread')
    await page.getByRole('dialog', { name: 'Chat history' }).getByRole('button', { name: 'New chat' }).click()
    await button('Close chat').click()
    await page.reload()
    // No selected chat. The history index alone must restore the indicator.
    await expect(badge).toBeVisible()
    await button('Chat history').click()
    const receipt = page.waitForResponse((r) => r.url().endsWith('/read') && r.status() === 204)
    await unread.click()
    await receipt
    await expect(badge).toHaveCount(0)
    await expect(log).toContainText('Test reply 3')
    await expect(log).not.toContainText('unfinished diagram')
    await page.reload()
    await expect(log).toContainText('Test reply 3')
    await expect(badge).toHaveCount(0)
    await expect(button('Expand diagram')).toBeVisible({ timeout: 12000 })
    await button('Close chat').click()
    await page.reload()
    await expect(page.locator('.blog-prose')).toBeVisible()
    await expect(log).toHaveCount(0)
    await button('Chat history').click()
    await expect(unread).toHaveCount(0)
    await history.getByRole('button', { name: /Use the visible excerpt/ }).click()
    await expect(log).toContainText('Test reply 3')
    await button('Chat history').click()
    await history.getByRole('button', { name: 'Remove current chat' }).click()
    await button('Remove chat').click()
    await expect(log).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.blog-prose')).toBeVisible()
    await button('Chat history').click()
    await expect(history.getByRole('button', { name: 'New chat' })).toBeVisible()
    await expect(history.locator('.sf-saved-chat')).toHaveCount(0)
    assert.equal(requests.length, 3)
    assert.deepEqual(edits, [{ saved: true }])
    assert.deepEqual(errors, [])
    await page.keyboard.press('Escape')
    await checkComposer(page, shot)
    assert.deepEqual(errors, [])
    console.log('Blog reader passed')
  } catch (e) {
    await shot('failed')
    throw e
  } finally {
    await browser.close()
    await server.close()
  }
})
