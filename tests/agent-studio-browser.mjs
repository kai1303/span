import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'
import {
  sampleAutomations,
  sampleStudio,
  sampleWorkflowVersions,
} from '../src/domains/workspace/sampleAutomations.ts'
const server = await preview({
  configFile: false,
  build: { outDir: process.env.STUDIO_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 5396 },
})
const origin = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  for (const [role, width, demo] of [
    ['em', 1366, true],
    ['ic', 390, true],
    ['em', 1366, false],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      reducedMotion: width === 390 ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(15000)
    const errors = []
    const writes = []
    const answers = []
    const output =
      '**PR #42 needs a reviewer.**\n\n- Ask the `checkout` owner to [review the change](https://example.com/pr/42) before release.'
    const copies = []
    await page.exposeFunction('recordCopy', (text) => copies.push(text))
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: window.recordCopy } })
    })
    const decisions = []
    let approval = ''
    let failVersions = true
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', async (route) => {
      const request = route.request()
      const pathname = new URL(request.url()).pathname
      if (!request.url().startsWith(origin)) return route.abort()
      if (!pathname.startsWith('/api/')) return route.continue()
      if (/^\/api\/v1\/workspaces\/[^/]+$/.test(pathname))
        return route.fulfill({
          json: { revision: 1, data: role === 'em' ? exampleData() : contributorExample() },
          headers: { ETag: '"1"' },
        })
      if (pathname.endsWith('/integrations/google-calendar'))
        return route.fulfill({ json: { selected: [], history: [], calendars: [], connected: false } })
      if (pathname.endsWith('/integrations/github'))
        return route.fulfill({
          json: {
            selection: { repos: ['demo/storefront'], delivery: true, requests: true },
            connected: true,
            samples: [],
            history: [],
            paused: false,
          },
        })
      if (pathname.endsWith('/outbound'))
        return route.fulfill({ json: { jobs: [], history: [], version: 0 } })
      if (pathname.endsWith('/infrastructure/setup') || pathname.endsWith('/ai-sync'))
        return route.fulfill({ status: 503, json: { title: 'Unavailable in test' } })
      if (!demo && pathname.endsWith('/agents/codex/skills'))
        return route.fulfill({
          json: [
            {
              name: 'release-review',
              agent: 'codex',
              id: 'a'.repeat(64),
              origin: 'Personal',
              description: 'Review releases',
            },
          ],
        })
      if (!demo && pathname.endsWith('/integrations/github/pull-requests'))
        return route.fulfill({
          json: {
            selection: { repos: ['demo/span'] },
            paused: false,
            samples: [
              {
                repo: 'demo/span',
                open: 1,
                merged: 2,
                waiting: [{ number: 42, title: 'Checkout retry policy' }],
              },
            ],
          },
        })
      if (!demo && pathname.endsWith('/answers')) {
        const body = request.postDataJSON()
        answers.push(body)
        if (answers.length === 7) await new Promise((resolve) => setTimeout(resolve, 1500))
        if (answers.length === 3)
          return route.fulfill({ status: 503, json: { title: 'Provider unavailable' } })
        return route.fulfill({
          contentType: 'application/x-ndjson',
          body:
            JSON.stringify({
              text: answers.length === 2 ? '**Review required.** Check the retry policy.' : output,
            }) + '\n{"done":true}\n',
        })
      }
      if (pathname.includes('/ai-sync/automations')) {
        if (demo) errors.push('Example fetched personal automations')
        const suffix = pathname.split('/automations')[1]
        if (request.method() !== 'GET') {
          assert.equal(Number(request.headers()['x-sync-version']), sampleAutomations('').data.version)
          if (suffix.includes('/approvals/')) {
            const rule = sampleAutomations('').data.rules.at(-1)
            assert.equal(suffix, '/' + rule.id + '/approvals/' + approval)
            decisions.push(request.method())
            approval = ''
            return route.fulfill({ json: { id: rule.id } })
          }
          writes.push([request.method(), suffix, request.postDataJSON()])
          assert.equal(request.headers()['if-match'], '"1"')
          const result = sampleAutomations(suffix, { method: request.method(), body: request.postData() })
          return route.fulfill({ json: { id: result.data.rules.at(-1).id } })
        }
        if (suffix.startsWith('/profiles/'))
          return route.fulfill({ json: sampleStudio(suffix.split('/')[2]), headers: { ETag: '"1"' } })
        if (suffix.endsWith('/versions')) {
          if (failVersions) {
            failVersions = false
            return route.fulfill({ status: 503, json: { title: 'History unavailable' } })
          }
          return route.fulfill({ json: sampleWorkflowVersions(suffix.split('/')[1]) })
        }
        const listing = sampleAutomations('').data
        const latest = listing.rules.at(-1)
        if (latest?.config.name === 'Release reviewer')
          latest.last = {
            at: 1785000000,
            error: null,
            items: [],
            added: 0,
            trace: [
              {
                step: 'Sources',
                input: 'Manual',
                output: '2 records',
                ms: 30,
                sources: [{ app: 'github', count: 2 }],
              },
              {
                step: 'First pass',
                input: '2 records',
                output: '1 finding',
                ms: 142,
                agent: 'codex',
                findings: ['Review pull request'],
              },
              { step: 'Condition', input: 'Any findings', output: 'Matched', ms: 0 },
              {
                step: 'Second pass',
                input: '2 records and 1 mapped finding',
                output: '0 findings',
                ms: 210,
                fields: ['kind'],
                profile: 'Engineering analyst',
                agent: 'claude',
              },
              { step: 'Output', input: '0 findings', output: 'Briefing', ms: 1 },
            ],
          }
        if (approval) {
          const workflow = listing.rules.at(-1)
          workflow.config.enabled = true
          workflow.approval = { id: approval, at: 1785000000 }
        }
        return route.fulfill({ json: listing, headers: { ETag: '"1"' } })
      }
      if (request.method() !== 'GET') errors.push(request.method() + ' ' + pathname)
      return route.fulfill({ json: [] })
    })
    const shot = async (name) => {
      if (!process.env.STUDIO_SHOTS) return
      // Let Motion finish moving the tab indicator before capturing the selected panel.
      await page.waitForTimeout(500)
      await page.screenshot({
        path: process.env.STUDIO_SHOTS + '/' + name + width + '.png',
        animations: 'disabled',
      })
    }
    const button = (name) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const base = origin + '?role=' + role + (demo ? '&example' : '')
    await page.goto(base + '#/agent-studio')
    await button('Customize Code reviewer').click()
    await dialog.getByLabel('Agent name').fill('Release reviewer')
    const tab = (name) => dialog.getByRole('tab', { name })
    const excerpt = dialog.getByLabel('Reference excerpt')
    const input = dialog.getByPlaceholder('Enter sample input')
    const sample =
      'PR #42 changes the checkout retry policy. CI passed, but nobody has reviewed it. Can we release?'
    await input.fill(sample)
    await tab('Knowledge').click()
    await excerpt.fill('Checkout changes require one owner review.')
    await tab('Memory').click()
    await dialog.getByLabel('Agent notes').fill('Keep the recommendation brief.')
    await tab('Tools').click()
    const tools = dialog.getByRole('switch', { name: 'Span MCP for the next test' })
    await expect(tools).not.toBeChecked()
    if (demo) {
      await expect(tools).toBeDisabled()
      await expect(button('Test agent')).toHaveCount(0)
      await button('Preview request').click()
      await expect(dialog).toContainText('Checkout changes require one owner review.')
      await button('Preview request').click()
    } else {
      await tools.check()
      await button('Test with Span MCP').click()
      const response = dialog.getByLabel('Test response')
      await expect(response.locator('strong')).toHaveText('PR #42 needs a reviewer.')
      await expect(response.locator('li code')).toHaveText('checkout')
      await expect(response.getByRole('link', { name: 'review the change' })).toHaveAttribute(
        'href',
        'https://example.com/pr/42',
      )
      await button('Copy Markdown').click()
      await expect(button('Copied')).toBeVisible()
      assert.deepEqual(copies, [output])
      await expect(tools).not.toBeChecked()
      assert.equal(answers[0].spanMcp, true)
      assert.equal(answers[0].quote, 'Checkout changes require one owner review.')
      assert.ok(answers[0].question.includes('Keep the recommendation brief.'))
    }
    await tab('Instructions').click()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'Studio overflow')
    await shot('editor')
    if (!demo) {
      await tab('Knowledge').click()
      await button('Clear excerpt').click()
      await tab('Memory').click()
      await button('Clear notes').click()
      await input.fill('Changed input')
      await tab(/Run history/).click()
      await expect(button('Compare runs')).toHaveCount(0)
      await button('Run 1 · Codex · Completed').click()
      await expect(dialog).toContainText('Checkout changes require one owner review.')
      await tab('Instructions').click()
      await shot('history')
      await button('Reuse input').click()
      await expect(input).toHaveValue(sample)
      await button('Test agent').click()
      await expect(dialog).toContainText('Completed · Run 2')
      assert.deepEqual(Object.keys(answers[1]).sort(), ['agent', 'question'])
      assert.ok(!answers[1].question.includes('Keep the recommendation brief.'))
      await button('Test agent').click()
      await expect(dialog).toContainText('Provider unavailable')
      await tab(/Run history/).click()
      await expect(dialog).toContainText('Run 3 · Codex · Failed')
      await tab('Memory').click()
      await dialog.getByLabel('Agent notes').fill('Keep the recommendation brief.')
      await tab('Knowledge').click()
      await excerpt.fill('Checkout changes require one owner review.')
    }
    await tab('Test suite').click()
    await button('Add current input').click()
    await expect(dialog.getByLabel('Scenario input')).toHaveValue(sample)
    await dialog.getByLabel('Scenario name').fill('Owner review')
    await dialog.getByLabel('Expected text').fill('REVIEWER')
    await button('Add scenario').click()
    await dialog.getByLabel('Scenario name').last().fill('Owner review')
    await dialog.getByLabel('Scenario input').last().fill('Is the gate open?')
    await expect(button('Save profile')).toBeDisabled()
    await dialog.getByLabel('Scenario name').last().fill('Release gate')
    await dialog.getByLabel('Expected text').last().fill('Blocked')
    if (demo) await expect(button('Run suite')).toHaveCount(0)
    await button('Save profile').click()
    const profile = page.getByRole('region', { name: 'Release reviewer' })
    await expect(profile).toBeVisible()
    await shot('studio')
    const openProfile = () =>
      profile.getByRole('button', { name: demo ? 'Edit' : 'Edit & test', exact: true }).click()
    if (!demo) await page.reload()
    await openProfile()
    await tab('Knowledge').click()
    await expect(excerpt).toHaveValue('Checkout changes require one owner review.')
    await tab('Memory').click()
    await expect(dialog.getByLabel('Agent notes')).toHaveValue('Keep the recommendation brief.')
    await tab('Tools').click()
    await expect(tools).not.toBeChecked()
    if (!demo) {
      await tab(/Run history/).click()
      await expect(dialog).toContainText('Run 3 · Codex · Failed')
      await button('Compare runs').click()
      const comparison = page.getByRole('dialog', { name: 'Compare runs' })
      await expect(comparison.getByText(sample, { exact: true })).toHaveCount(1)
      await expect(comparison.locator('.ar-markdown strong')).toHaveText([
        'PR #42 needs a reviewer.',
        'Review required.',
      ])
      const differences = comparison.getByRole('status', { name: 'Run differences' })
      await expect(differences).toContainText('Instructions or memory')
      await expect(differences).toContainText('Knowledge')
      await shot('comparison')
      await button('Swap runs').click()
      await expect(comparison.locator('.ar-markdown strong').first()).toHaveText('Review required.')
      await button('Swap runs').click()
      await button('Copy run 1 Markdown').click()
      await expect(button('Copied')).toBeVisible()
      assert.equal(copies.at(-1), output)
      await comparison.getByRole('tab', { name: 'Requests' }).click()
      await expect(comparison).toContainText('Checkout changes require one owner review.')
      await expect(comparison).toContainText('Span MCP enabled')
      await shot('requests')
      await comparison.getByRole('tab', { name: 'Responses' }).click()
      await comparison.getByRole('button', { name: /Second run/ }).click()
      await expect(page.getByRole('option', { name: /Run 1 ·/ })).toHaveCount(0)
      await page.getByRole('option', { name: /Run 3 · Codex · Failed/ }).click()
      await expect(comparison).toContainText('Provider unavailable')
      await page.setViewportSize({ width: 390, height: 850 })
      await shot('narrow')
      assert.ok(await comparison.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      await page.setViewportSize({ width, height: 850 })
      await page.keyboard.press('Escape')
      await expect(comparison).toHaveCount(0)
      await expect(button('Compare runs')).toBeFocused()
      assert.equal(answers.length, 3)
      await button('Run 1 · Codex · Completed').click()
      await expect(dialog.locator('.studio-result strong')).toHaveText('PR #42 needs a reviewer.')
      await button('Copy Markdown').click()
      await expect(button('Copied')).toBeVisible()
      assert.deepEqual(copies, [output, output, output])
      await tab('Instructions').click()
      await dialog.getByLabel('Agent name').fill('Unsaved rename')
      await button('Rerun with Codex').click()
      await expect(input).toHaveValue(sample)
      await expect(dialog).toContainText('Completed · Run 4')
      assert.ok(answers[3].question.endsWith(sample))
      assert.ok(answers[3].question.includes('Keep the recommendation brief.'))
      assert.equal(answers[3].quote, 'Checkout changes require one owner review.')
      assert.equal(answers[3].spanMcp, undefined)
      await button('Cancel').click()
      await page.reload()
      await openProfile()
      await tab('Knowledge').click()
      await tab(/Run history/).click()
      await expect(dialog).toContainText('Run 4 · Codex · Completed')
      await shot('restored')
      await button('Clear history').click()
      await expect(dialog).toContainText('No tests yet.')
      await button('Cancel').click()
      await openProfile()
      await tab(/Run history/).click()
      await expect(dialog).toContainText('No tests yet.')
      await tab('Tools').click()
      await tools.check()
      await tab('Test suite').click()
      await expect(dialog.getByText('Release gate', { exact: true })).toBeVisible()
      await button('Run suite').click()
      await expect(button('Run suite')).toBeEnabled()
      await expect(dialog.getByText('Matched', { exact: true })).toBeVisible()
      await expect(dialog.getByText('No match', { exact: true })).toBeVisible()
      await expect(tools).not.toBeChecked()
      assert.equal(answers.length, 6)
      assert.ok(answers[4].question.endsWith(sample))
      assert.ok(answers[5].question.endsWith('Is the gate open?'))
      assert.ok(answers.slice(4).every((a) => !a.spanMcp && a.quote && !a.question.includes('REVIEWER')))
      await dialog
        .locator('.ds-modal-content')
        .first()
        .evaluate((el) => (el.scrollTop = 0))
      await shot('suite')
      await button('Cancel').click()
      await page.reload()
      await openProfile()
      await tab('Test suite').click()
      await expect(dialog.getByText('No match', { exact: true })).toBeVisible()
      await button('Run suite').click()
      await expect.poll(() => answers.length).toBe(7)
      await button('Stop suite').click()
      await expect(button('Run suite')).toBeEnabled()
      await tab(/Run history/).click()
      await expect(dialog).toContainText('Owner review · Stopped')
      await expect(dialog).toContainText('Release gate · No match')
      await expect(dialog).toContainText('Owner review · Matched')
      await shot('suite-history')
      await tab('Test suite').click()
      await button('Remove scenario 2').click()
      await expect(dialog.getByText('Release gate', { exact: true })).toHaveCount(0)
      await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
      await expect(dialog.getByLabel('Scenario name')).toHaveValue('Owner review')
      await button('Done').click()
      await tab('Memory').click()
      await button('Clear notes').click()
      await tab('Knowledge').click()
      await button('Clear excerpt').click()
      await button('Save profile').click()
      await openProfile()
      await tab('Memory').click()
      await expect(dialog.getByLabel('Agent notes')).toHaveValue('')
      await tab('Knowledge').click()
      await expect(excerpt).toHaveValue('')
      await button('Versions').click()
      const versions = page.getByRole('dialog', { name: 'Agent versions' })
      await expect(versions).toContainText('Checkout changes require one owner review.')
      await shot('versions')
      await versions.getByRole('button', { name: 'Restore to draft' }).click()
      await tab('Knowledge').click()
      await expect(excerpt).toHaveValue('Checkout changes require one owner review.')
      await tab('Tools').click()
      await dialog.getByRole('switch', { name: 'Include memory' }).uncheck()
      await dialog.getByRole('switch', { name: 'Include knowledge' }).uncheck()
      await dialog.getByRole('switch', { name: 'Allow Span MCP requests' }).uncheck()
      await expect(tools).toBeDisabled()
      await dialog.getByRole('switch', { name: 'Allow delegation' }).check()
      await button('Save profile').click()
      await page.reload()
      await openProfile()
      await tab('Tools').click()
      await expect(tools).toBeDisabled()
      await expect(dialog.getByRole('switch', { name: 'Allow delegation' })).toBeChecked()
      await input.fill('Review the change')
      await button('Test agent').click()
      await expect(button('Follow up')).toBeVisible()
      assert.equal(answers[7].quote, undefined)
      assert.ok(!answers[7].question.includes('Keep the recommendation brief.'))
      await button('Follow up').click()
      await input.fill('Who should review it?')
      await button('Send follow-up').click()
      await expect(button('Delegate')).toBeEnabled()
      assert.ok(answers[8].question.includes('Review the change'))
      assert.ok(answers[8].question.includes('PR #42 needs a reviewer.'))
      assert.ok(answers[8].question.endsWith('Who should review it?'))
      await button('Delegate').click()
      const handoff = page.getByRole('dialog', { name: 'Delegate response' })
      await handoff.getByLabel('Task for this agent').fill('Assess the delivery risk.')
      await handoff.getByLabel(/Response excerpt/).fill('PR 42 needs review.')
      await shot('handoff')
      await handoff.getByRole('button', { name: 'Send to Engineering analyst' }).click()
      await expect(dialog).toContainText('Completed · Run 6 · Engineering analyst')
      await expect(button('Save profile')).toBeEnabled()
      assert.equal(answers[9].quote, 'PR 42 needs review.')
      assert.equal(
        answers[9].question,
        sampleAutomations('').data.profiles.analyst.instructions +
          '\n\nTest input\nAssess the delivery risk.',
      )
      assert.equal(answers[9].spanMcp, undefined)
      await button('Analytics').click()
      const analytics = page.getByRole('dialog', { name: 'Run analytics' })
      await analytics.getByLabel('Input USD per million tokens').fill('2')
      await analytics.getByLabel('Output USD per million tokens').fill('6')
      await expect(analytics).toContainText('6 priced runs')
      await shot('analytics')
      await analytics.getByRole('button', { name: 'Apply rates to draft' }).click()
      await button('Save profile').click()
      await page.reload()
      await openProfile()
      await button('Analytics').click()
      await expect(analytics.getByLabel('Output USD per million tokens')).toHaveValue('6')
      await analytics.getByRole('button', { name: 'Back' }).click()
      await tab('Knowledge').click()
      await expect(excerpt).toHaveValue('Checkout changes require one owner review.')
      await button('Cancel').click()
      await button('Duplicate Release reviewer').click()
      await expect(dialog.getByLabel('Agent name')).toHaveValue('Release reviewer copy')
      await tab('Knowledge').click()
      await expect(excerpt).toHaveValue('Checkout changes require one owner review.')
      await tab('Tools').click()
      await expect(dialog.getByRole('switch', { name: 'Allow delegation' })).not.toBeChecked()
      await tab(/Run history/).click()
      await expect(dialog).toContainText('No tests yet.')
      await button('Cancel').click()
      await page.getByRole('button', { name: /Use agent as template/ }).click()
      await page.getByRole('option', { name: /Release reviewer/ }).click()
      await tab('Knowledge').click()
      await expect(excerpt).toHaveValue('')
      await tab('Test suite').click()
      await expect(dialog).toContainText('0 / 10')
    }
    await button('Cancel').click()
    await page
      .getByRole('region', { name: 'Engineering analyst' })
      .getByRole('button', { name: demo ? 'Edit' : 'Edit & test', exact: true })
      .click()
    await tab('Knowledge').click()
    await expect(excerpt).toHaveValue('')
    await tab('Memory').click()
    await expect(dialog.getByLabel('Agent notes')).toHaveValue('')
    await button('Cancel').click()
    if (!demo) {
      await openProfile()
      await tab('Tools').click()
      await dialog.getByRole('switch', { name: 'Include knowledge' }).check()
      await button('Browse skills').click()
      await page.getByRole('button', { name: /Installed skill/ }).click()
      await page.getByRole('option', { name: /release-review/ }).click()
      await shot('skills')
      await tab('Knowledge').click()
      await button('Browse sources').click()
      await page.getByRole('button', { name: /Knowledge source/ }).click()
      await page.getByRole('option', { name: /GitHub · demo\/span/ }).click()
      await button('GitHub · demo/span').click()
      await expect(dialog).toContainText('#42 Checkout retry policy')
      await shot('sources')
      await button('Save profile').click()
      await page.reload()
      await openProfile()
      await input.fill('Check this release')
      await button('Test agent').click()
      await expect(button('Follow up')).toBeVisible()
      assert.equal(answers.at(-1).skill.name, 'release-review')
      assert.ok(answers.at(-1).quote.includes('demo/span'))
      await button('Cancel').click()
    }
    await profile.getByText('Use in workflow').click()
    const editor = page.getByRole('region', { name: 'Workflow editor' })
    const mode = (name) =>
      page.getByRole('tablist', { name: 'Automation canvas' }).getByRole('tab', { name, exact: true })
    const canvas = editor.getByRole('group', { name: 'Workflow steps' })
    const node = (name) => canvas.getByRole('button', { name })
    const edges = canvas.locator('.cm-paths path[data-state]')
    const first = node(/Edit first pass/)
    const sourcesNode = node(/Edit sources/)
    const nameField = editor.getByPlaceholder('Name your automation')
    const undo = editor.getByRole('button', { name: 'Undo', exact: true })
    const redo = editor.getByRole('button', { name: 'Redo', exact: true })
    await expect(undo).toBeDisabled()
    await expect(redo).toBeDisabled()
    await nameField.selectText()
    await nameField.pressSequentially('Release reviewer draft')
    await expect(nameField).toHaveValue('Release reviewer draft')
    await undo.click()
    await expect(redo).toBeEnabled()
    await expect(nameField).toHaveValue('Release reviewer')
    await expect(mode('Edit')).toHaveAttribute('aria-selected', 'true')
    await expect(dialog).toHaveCount(0)
    await sourcesNode.click()
    const calendar = editor.getByLabel('Include Google Calendar')
    await calendar.check()
    await editor.getByText('Include event details on every run').click()
    await calendar.uncheck()
    await expect(calendar).not.toBeChecked()
    await calendar.press('Meta+z')
    await expect(calendar).toBeChecked()
    await expect(editor.getByLabel('Include event details on every run')).toBeChecked()
    await redo.click()
    await expect(calendar).not.toBeChecked()
    await editor.getByLabel('Include GitHub').check()
    await first.click()
    await editor.getByRole('button', { name: /Conditional agent/ }).click()
    await page.getByRole('option', { name: /Engineering analyst/ }).click()
    await sourcesNode.click()
    await expect(editor.getByLabel('Include GitHub')).not.toBeChecked()
    await editor.getByLabel('Include GitHub').check()
    await node(/Edit otherwise agent/).click()
    await editor.getByRole('button', { name: /Otherwise agent/ }).click()
    await page.getByRole('option', { name: /Release reviewer/ }).click()
    await editor.getByRole('switch', { name: 'Finding type' }).check()
    await sourcesNode.click()
    await expect(editor.getByLabel('Include GitHub')).not.toBeChecked()
    await editor.getByLabel('Include GitHub').check()
    await node(/Edit trigger/).click()
    await editor.getByRole('switch', { name: 'Approve before running' }).check()
    await editor.getByRole('button', { name: /Frequency/ }).click()
    await page.getByRole('option', { name: /Synced GitHub/ }).click()
    await node(/Edit output/).click()
    await expect(editor.getByRole('button', { name: /Output policy/ })).toBeVisible()
    await node(/Edit second pass/).click()
    await expect(editor).toContainText('same source sample')
    await page.mouse.move(0, 0)
    await shot('branch')
    await expect(edges).toHaveCount(6)
    await expect(edges.first()).not.toHaveCSS('stroke', 'none')
    const top = (loc) => loc.evaluate((el) => parseFloat(el.style.top))
    const before = await top(first)
    await first.press('ArrowDown')
    await expect.poll(() => top(first)).toBeGreaterThan(before)
    const moved = await top(first)
    await first.press('Control+z')
    await expect.poll(() => top(first)).toBeCloseTo(before, 1)
    await first.press('Control+Shift+z')
    await expect.poll(() => top(first)).toBeCloseTo(moved, 1)
    await button('Reset positions').click()
    await expect.poll(() => top(first)).toBeCloseTo(before, 1)
    await undo.click()
    await expect.poll(() => top(first)).toBeCloseTo(moved, 1)
    await page.mouse.move(0, 0)
    await shot('history-actions')
    let sourceTop
    if (!demo) {
      await sourcesNode.click()
      const start = await top(sourcesNode)
      const box = await sourcesNode.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 30, { steps: 5 })
      await page.mouse.up()
      const expected = start - (30 * 100) / (await canvas.boundingBox()).height
      await expect.poll(async () => Math.abs((await top(sourcesNode)) - expected)).toBeLessThan(0.4)
      sourceTop = await top(sourcesNode)
      await undo.click()
      await expect.poll(() => top(sourcesNode)).toBeCloseTo(start, 1)
      await redo.click()
      await expect.poll(() => top(sourcesNode)).toBeCloseTo(sourceTop, 1)
      await first.click()
      await editor.getByText('Enable schedule').click()
      await button('Review schedule').click()
      await expect(dialog).toContainText('same source sample')
      await expect(dialog).toContainText('demo/storefront')
      await button('Back').click()
      await editor.getByText('Enable schedule').click()
    }
    await page.mouse.move(0, 0)
    await shot('canvas')
    assert.ok(await editor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'Workflow overflow')
    await button('Save paused').click()
    await expect(mode('Overview')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('group', { name: 'Automations' })).toContainText('Any findings')
    await shot('workflows')
    if (!demo) {
      await page
        .getByRole('button', { name: /View results/ })
        .last()
        .click()
      await expect(mode('Inspect')).toHaveAttribute('aria-selected', 'true')
      await expect(dialog).toHaveCount(0)
      const path = page.getByRole('group', { name: 'Executed path' })
      await expect(path.locator('path[data-state]')).toHaveCount(4)
      await path.getByRole('button', { name: /First pass/ }).click()
      const inspector = page.getByRole('region', { name: 'Execution inspector' })
      await expect(inspector).toContainText('Review pull request')
      await path.getByRole('button', { name: /Second pass/ }).click()
      await expect(inspector).toContainText('Mapped · Finding type')
      await page.mouse.move(0, 0)
      await shot('inspector')
      await mode('Edit').click()
    } else {
      await page
        .getByRole('group', { name: 'Automations' })
        .getByText('Release reviewer', { exact: true })
        .click()
    }
    await expect(nameField).toHaveValue('Release reviewer')
    await expect.poll(() => top(first)).toBeCloseTo(moved, 1)
    await expect(undo).toBeDisabled()
    await expect(redo).toBeDisabled()
    if (!demo) await expect.poll(() => top(sourcesNode)).toBeCloseTo(sourceTop, 1)
    await node(/Edit second pass/).click()
    await editor.getByRole('button', { name: /Conditional agent/ }).click()
    await page.getByRole('option', { name: 'Off', exact: true }).click()
    await expect(edges).toHaveCount(3)
    await undo.click()
    await expect(edges).toHaveCount(6)
    await node(/Edit second pass/).click()
    await expect(editor.getByRole('switch', { name: 'Finding type' })).toBeChecked()
    await redo.click()
    await expect(edges).toHaveCount(3)
    await editor.getByRole('button', { name: /Conditional agent/ }).click()
    await page.getByRole('option', { name: /Engineering analyst/ }).click()
    await expect(edges).toHaveCount(6)
    await mode('Overview').click()
    await expect(dialog).toContainText('Discard workflow changes?')
    await dialog.getByRole('button', { name: 'Discard changes' }).click()
    await page
      .getByRole('group', { name: 'Automations' })
      .getByText('Engineering blockers', { exact: true })
      .click()
    await expect(nameField).toHaveValue('Engineering blockers')
    await sourcesNode.click()
    await expect(editor.getByLabel('Include GitHub')).toBeChecked()
    await mode('Inspect').click()
    await expect(page.getByText(/No recorded run/)).toBeVisible()
    await expect(page.getByRole('group', { name: 'Planned steps' })).toHaveAttribute('data-movable', 'false')
    await mode('Overview').click()
    assert.ok(await page.locator('main > .scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.equal(answers.length, demo ? 0 : 11)
    if (!demo) {
      assert.equal(writes[0][1], '/profiles')
      assert.deepEqual(Object.keys(writes[0][2].profile).sort(), ['agent', 'instructions', 'name'])
      assert.equal(writes[0][2].studio.history.length, 3)
      assert.equal(writes[1][2].profile.name, 'Release reviewer')
      assert.equal(writes[1][2].studio.history.length, 4)
      assert.equal(writes[2][2].studio.history.length, 0)
      assert.equal(writes[3][2].studio.history.length, 2)
      assert.equal(writes[4][2].studio.history.length, 3)
      assert.equal(writes[5][2].studio.scenarios.length, 1)
      assert.ok(!JSON.stringify(writes.at(-1)[2]).includes('Owner review'))
      assert.equal(writes.at(-1)[1], '')
      assert.equal(writes.at(-1)[2].branch.profile.name, 'Engineering analyst')
      assert.equal(writes.at(-1)[2].enabled, false)
      assert.equal(writes.at(-1)[2].branch.otherwise.name, 'Release reviewer')
      assert.equal(writes.at(-1)[2].requireApproval, true)
      assert.equal(writes.at(-1)[2].frequency, 'pullRequestChanged')
      assert.equal(writes.at(-1)[2].layout.agent[1], 120)
      assert.deepEqual(writes.at(-1)[2].branch.mapping, ['kind'])
      for (const action of ['Skip', 'Approve and run']) {
        approval = crypto.randomUUID()
        await button('Refresh automations').click()
        await button('Review run').click()
        await expect(dialog).toContainText('demo/storefront')
        await expect(dialog).toContainText('Otherwise → Release reviewer')
        await expect(dialog).toContainText('Engineering analyst')
        await shot('approval')
        await button(action).click()
        await expect(dialog).toHaveCount(0)
        await expect(button('Review run')).toHaveCount(0)
      }
      assert.deepEqual(decisions, ['DELETE', 'POST'])
    }
    if (!demo) {
      await page.goto(base + '#/integrations')
      await expect(mode('Overview')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('group', { name: 'Connection map' })).toBeVisible()
      await mode('Edit').click()
      await expect(editor).toBeVisible()
      await mode('Inspect').click()
      await expect(mode('Inspect')).toHaveAttribute('aria-selected', 'true')
      await page
        .locator('.auto-mode-bar')
        .getByRole('button', { name: /Workflow/ })
        .click()
      await page.getByRole('option', { name: 'Release reviewer' }).click()
      await expect(page.getByRole('group', { name: 'Executed path' })).toBeVisible()
      await mode('Overview').click()
      await expect(page.getByRole('group', { name: 'Connection map' })).toBeVisible()
    }
    // Workflow version history stays inside the existing Edit mode.
    const openWorkflow = async (name) => {
      await page.getByRole('group', { name: 'Automations' }).getByText(name, { exact: true }).click()
      await expect(nameField).toHaveValue(name)
    }
    await openWorkflow('Engineering blockers')
    await nameField.fill('Delivery checks')
    await button('Save paused').click()
    await expect(editor).toHaveCount(0)
    if (!demo) await page.reload()
    await openWorkflow('Delivery checks')
    const history = editor.getByRole('region', { name: 'Workflow versions' })
    const versionsButton = editor.getByRole('button', { name: 'Versions', exact: true })
    await versionsButton.click()
    if (!demo) {
      await expect(history).toContainText('History unavailable')
      await history.getByRole('button', { name: 'Retry' }).click()
    }
    await expect(history).toContainText('Engineering blockers')
    await expect(history).toContainText('Delivery checks')
    await expect(history).toContainText('1 changed field')
    await history.getByRole('button', { name: /Compare with/ }).click()
    await page.getByRole('option', { name: /Version 2/ }).click()
    await history.getByRole('button', { name: 'Show all fields' }).click()
    await expect(history).toContainText('Every 4 hours')
    await history.getByRole('button', { name: 'Show changes only' }).click()
    await history.scrollIntoViewIfNeeded()
    assert.ok(await page.locator('main > .scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('workflow-versions')
    const beforeRestore = writes.length
    await history.getByRole('button', { name: 'Restore to draft' }).click()
    await expect(nameField).toHaveValue('Engineering blockers')
    await expect(history).toHaveCount(0)
    await expect(editor).toContainText('Version 1 restored to a paused draft')
    assert.equal(writes.length, beforeRestore)
    await undo.click()
    await expect(nameField).toHaveValue('Delivery checks')
    await expect(editor).not.toContainText('restored to a paused draft')
    await redo.click()
    await expect(nameField).toHaveValue('Engineering blockers')
    await button('Save paused').click()
    await openWorkflow('Engineering blockers')
    await versionsButton.click()
    await expect(history).toContainText('Restore version 2')
    await history.getByRole('button', { name: /Saved version/ }).click()
    await page.getByRole('option', { name: /Version 3/ }).click()
    await expect(history).toContainText('No differences')
    await expect(history.getByRole('button', { name: 'Restore to draft' })).toBeDisabled()
    await first.click()
    await expect(history).toHaveCount(0)
    await editor.getByRole('button', { name: 'Cancel' }).click()
    assert.deepEqual(errors, [])
    console.log(role, width, demo ? 'example' : 'simulated provider', 'passed')
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
