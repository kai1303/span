import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'

test('standalone landing page and tour', async (t) => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const root = server.resolvedUrls.local[0]
  for (const width of [1440, 818, 768, 541, 390, 320]) {
    await t.test(width + 'px', async () => {
      const errors = []
      const page = await browser.newPage({
        viewport: { width, height: 840 },
        reducedMotion: width < 1000 ? 'reduce' : 'no-preference',
      })
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('response', (r) => {
        if ((!r.ok() && r.status() !== 304) || !r.url().startsWith(root) || r.url().includes('/api/'))
          errors.push(r.url())
      })
      await page.goto(root)
      const button = (name) => page.getByRole('button', { name, exact: true })
      const dialog = page.getByRole('dialog')
      async function checkScramble(control) {
        const label = control.locator('.scramble-label')
        await expect(label).toBeVisible()
        const text = await label.textContent()
        await expect(control).toHaveAccessibleName(text)
        if (width !== 1440 && width !== 818) return
        await control.hover()
        const glyphs = label.locator('[data-glyph]')
        if (width === 1440) {
          await expect.poll(() => glyphs.count(), { timeout: 600 }).toBeGreaterThan(1)
          await expect(control).toHaveAccessibleName(text)
        } else {
          await expect(glyphs).toHaveCount(0)
        }
      }
      await expect(button('Take a tour')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      const rows =
        width > 760
          ? [
              [0, 1],
              [2, 3, 4],
            ]
          : width > 540
            ? [
                [1, 2],
                [3, 4],
              ]
            : []
      for (const part of ['h3', '.tile-copy']) {
        const tops = await page
          .locator('.feature-grid article > ' + part)
          .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top))
        assert.equal(tops.length, 5)
        for (const row of rows) {
          const positions = row.map((index) => tops[index])
          assert.ok(Math.max(...positions) - Math.min(...positions) < 1, 'Misaligned feature ' + part)
        }
      }
      const frame = () => page.locator('.bar-field').evaluate((canvas) => canvas.toDataURL())
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.bar-field')
        return (
          canvas.width > 300 &&
          canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)
        )
      })
      const links = page.getByRole('link', { name: 'Get started', exact: true })
      await expect(links).toHaveCount(2)
      const checkSingleLine = async (link) => {
        const rows = await link
          .locator('.scramble-label > span')
          .evaluateAll((letters) => letters.map((letter) => letter.getBoundingClientRect().top))
        assert.equal(new Set(rows).size, 1, 'Get started must stay on one line')
      }
      for (const link of await links.all()) {
        await expect(link).toHaveAttribute('href', 'https://github.com/kai1303/span#try-it-locally')
        await expect(link.locator('canvas')).toHaveCount(0)
        await expect(link.locator('.scramble-label')).toHaveText('Get started')
        await checkSingleLine(link)
      }
      const start = await frame()
      await page.waitForTimeout(250)
      assert.equal((await frame()) === start, width < 1000)
      if (width === 1440 || width === 818) {
        const link = links.first()
        const glyphs = link.locator('[data-glyph]')
        await expect(glyphs).toHaveCount(0)
        const arrow = await link.locator('svg').boundingBox()
        await link.hover()
        if (width === 1440) {
          await expect.poll(() => glyphs.count(), { timeout: 600 }).toBeGreaterThan(1)
          assert.deepEqual(await link.locator('svg').boundingBox(), arrow)
          await checkSingleLine(link)
        }
        await expect(glyphs).toHaveCount(0)
        await expect(link).toHaveAccessibleName('Get started')
        await link.focus()
        await expect(link).toBeFocused()
        await expect(link).toHaveCSS('outline-style', 'solid')
      }
      await checkScramble(button('Take a tour'))
      await button('Take a tour').click()
      await checkScramble(button('Next'))
      await button('Next').click()
      await button('Previous view').click()
      for (const title of ['Home', 'Knowledge graph', 'Software Factory', 'Infrastructure']) {
        await expect(dialog.getByRole('heading')).toHaveText(title)
        await dialog.locator('img').evaluate((image) => image.decode())
        await button(title === 'Infrastructure' ? 'Done' : 'Next').click()
      }
      await expect(dialog).toHaveCount(0)
      await expect(button('Take a tour')).toBeFocused()
      if (width === 818) {
        await page.keyboard.press('Tab')
        await expect(button('Try an agent task')).toBeFocused()
        const screen = button('Open the workspace tour')
        await screen.focus()
        await expect(screen).toHaveCSS('outline-style', 'none')
        await screen.click()
        await expect(dialog.getByRole('heading')).toHaveText('Home')
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
      }
      const header = page.locator('header')
      await expect(header).toHaveText('')
      await expect(header.getByRole('link')).toHaveCount(2)
      await expect(header.getByRole('link', { name: 'Span' })).toHaveAttribute('href', '#top')
      const github = header.getByRole('link', { name: 'GitHub' })
      await expect(github).toHaveAttribute('href', 'https://github.com/kai1303/span')
      await expect(github.locator('svg')).toHaveCSS('color', 'rgb(255, 255, 255)')
      if (width === 1440 || width === 818) {
        const grid = page.locator('.feature-grid')
        await grid.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }))
        const looping = () =>
          page
            .locator('.tile-art')
            .evaluateAll(
              (art) =>
                art.filter((tile) =>
                  tile
                    .getAnimations({ subtree: true })
                    .some(
                      (animation) =>
                        animation.playState === 'running' &&
                        animation.effect.getTiming().iterations === Infinity,
                    ),
                ).length,
            )
        await expect.poll(looping).toBe(width === 1440 ? 4 : 0)
        if (width === 1440) {
          const agent = page.locator('.agent [data-illos-step]')
          const stage = await agent.getAttribute('data-illos-step')
          await expect(agent).not.toHaveAttribute('data-illos-step', stage)
          await page.locator('header').evaluate((el) => el.scrollIntoView({ behavior: 'instant' }))
          await expect.poll(looping).toBe(0)
        }
      }
      const cards = page.locator('.feature-grid')
      await expect(cards.locator('button, a, [role="button"], [tabindex]')).toHaveCount(0)
      if (width === 818) {
        const url = page.url()
        for (const card of await cards.getByRole('article').all()) {
          await card.click()
          await expect(dialog).toHaveCount(0)
          assert.equal(page.url(), url)
        }
      }
      await checkScramble(button('Try an agent task'))
      await button('Try an agent task').click()
      await checkScramble(button('Code'))
      await checkScramble(button('Run example'))
      for (const action of ['Run example', 'Run checks', 'Approve example', 'Start over']) {
        await button(action).click()
        await expect(dialog.locator('.work-update [data-glyph]')).toHaveCount(0)
      }
      await expect(button('Run example')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(button('Try an agent task')).toBeFocused()
      const questions = page.locator('.questions button')
      await expect(page.locator('.answer-panel p')).toContainText('31 releases')
      await checkScramble(questions.nth(1))
      await questions.nth(1).click()
      await expect(page.locator('.plot-labels span').first()).toHaveText('8h')
      await questions.nth(2).click()
      await expect(page.locator('.plot strong')).toHaveText('94%')
      await questions.first().click()
      await expect(page.locator('.plot-labels span')).toHaveCount(7)
      await checkScramble(page.getByRole('link', { name: 'Read about security' }))
      const footer = page.locator('#footer')
      await footer.scrollIntoViewIfNeeded()
      const link = (name) => footer.getByRole('link', { name, exact: true })
      const wordmark = footer.locator('.wordmark canvas')
      await expect(wordmark).toBeInViewport()
      await expect(link('Back to top')).toHaveAttribute('href', '#top')
      for (const name of ['Docs', 'Security', 'GitHub']) {
        await expect(link(name)).toBeInViewport()
      }
      const sample = () => wordmark.evaluate((canvas) => canvas.toDataURL())
      const first = await sample()
      await page.waitForTimeout(250)
      assert.equal((await sample()) === first, width < 1000)
      await checkScramble(link('Docs'))
      await checkScramble(button('Licenses'))
      await button('Licenses').click()
      for (const name of ['Illos license', 'Inter license']) {
        const url = await dialog.getByRole('link', { name, exact: true }).getAttribute('href')
        const response = await page.request.get(new URL(url, root).href)
        assert.ok(response.ok())
        assert.match(await response.text(), /copyright/i)
      }
      await page.keyboard.press('Escape')
      await expect(button('Licenses')).toBeFocused()
      await link('Back to top').click()
      await expect(page.locator('header')).toBeInViewport()
      if (width === 818) {
        await page.goto('about:blank')
        await page.goto(root + '#workspace')
        await expect(page.locator('#workspace')).toBeInViewport({ ratio: 0.9 })
      }
      assert.deepEqual(errors, [])
      await page.close()
    })
  }
})
