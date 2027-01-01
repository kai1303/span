// Run against the production build. All workspace reads use local fixtures.
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { contributorExample } from '../src/domains/workspace/sampleContributor.ts'

const server = await preview({
  configFile: false,
  build: { outDir: process.env.SPAN_TEST_DIST ?? 'dist' },
  preview: { host: '127.0.0.1', port: 5363, strictPort: false },
})
const browser = await chromium.launch({
  executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
})
try {
  for (const role of ['ic', 'em']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    const board = sampleFactory(Date.now())
    const [review, delivered] = board.runs
    delivered.commit = 'd'.repeat(40)
    const data = contributorExample()
    const history = new Map()
    const errors = []
    let subscriptions = 0
    const stream = Promise.withResolvers()
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(6000)
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (route.request().method() !== 'GET') return route.fulfill({ status: 405 })
      if (path.endsWith('/events')) {
        subscriptions++
        await stream.promise
        return route.fulfill({
          contentType: 'text/event-stream',
          body: 'data: ' + JSON.stringify(review) + '\n\n',
        })
      }
      if (path.endsWith('/agents')) return route.fulfill({ json: [] })
      if (path.endsWith('/agent-chats'))
        return route.fulfill({ json: [...history.keys()].map((id) => ({ id, title: review.title })) })
      if (path.includes('/agent-chats/')) return route.fulfill({ json: history.get(path.split('/').at(-1)) })
      if (path.includes('/integrations/')) return route.fulfill({ status: 503, json: {} })
      return route.fulfill({
        json: path.endsWith('/factory') ? board : { revision: 1, data },
        headers: { ETag: '"1"' },
      })
    })
    const open = () => page.goto(server.resolvedUrls.local[0] + 'index.html?role=' + role + '#/factory')
    const panel = page.locator('.cp-window')
    const composer = panel.locator('.cp-compose')
    const header = panel.locator('.cp-head')
    const chat = panel.getByRole('log').first()
    const toggle = header.getByRole('button', { name: /^Show (summary|chat)$/ })
    const track = panel.getByRole('list', { name: 'Task progress' })
    const checkStage = async (name) => {
      await expect(track).toHaveCount(0)
      const prompt = panel.locator('.cp-composer-prompt')
      if (['Coding', 'Testing', 'Delivery'].includes(name)) {
        await expect(prompt).toBeEmpty()
        await expect(prompt).toBeHidden()
        await expect(header.getByRole('button', { name: 'Run history' })).toBeInViewport()
      }
      await expect(composer).toHaveCount(1)
      await expect(composer.getByText('Connect agent')).toHaveCount(0)
      await expect(panel.locator('.cp-composer-prompt')).not.toContainText(
        /Questions only|when Codex connects|guidance when|Waiting for Codex/,
      )
      if (['Testing', 'Review', 'Delivery'].includes(name))
        await expect(panel.locator('.cp-composer-prompt')).not.toContainText(/\d+ (approved )?tasks?\b/)
    }
    const editor = composer.getByRole('textbox', { name: 'Message', exact: true })
    const close = () => panel.getByRole('button', { name: 'Close chat' }).click()
    const dot = (id) => page.locator(`.ds-radial-point[data-node='${id}']`)
    const checkIntakeContext = async (name) => {
      await expect(composer.locator('.cp-attachments')).toBeHidden()
      await expect(composer.getByRole('button', { name: /Toggle page context|Remove context/ })).toHaveCount(
        0,
      )
      await composer.getByRole('button', { name }).click()
      const menu = page.getByRole('menu', { name })
      await expect(menu.getByRole('menuitem', { name: 'Mention a ticket or repository' })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: 'Remove page context' })).toHaveCount(0)
      await menu.press('Escape')
    }
    await open()
    for (const id of ['example-482:3', 'example-482:0', 'example-482:1', 'example-482:2', 'example-471:4']) {
      await dot(id).click()
      await expect(chat).toBeVisible()
      await expect(toggle).toHaveCount(0)
      await expect(composer.getByRole('tab')).toHaveCount(0)
      if (id.endsWith(':0')) {
        await checkIntakeContext('More options')
        await expect(chat.locator('.cp-question').first()).toContainText(review.specKit.request.description)
        await expect(chat).not.toContainText('Saved request ·')
      }
      if (id.endsWith(':1')) {
        await expect(
          composer.getByRole('button', { name: /Toggle page context|Remove context/ }),
        ).toHaveCount(0)
        await composer.getByRole('button', { name: 'More options' }).click()
        const mention = page.getByRole('menuitem', { name: 'Mention ticket or repo' })
        await expect(mention).toBeVisible()
        await mention.press('Escape')
        await expect(panel.locator('.sf-coding')).toContainText('Ready for review')
        await panel.getByRole('button', { name: 'Full patch' }).click()
        await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
        await panel.getByRole('button', { name: 'Close details' }).click()
      }
      await editor.focus()
      if (id.startsWith('example-482') && !id.endsWith(':3')) {
        await expect(editor).toHaveText('Draft example-482:3')
      } else await editor.fill('Draft ' + id)
      if (id.endsWith(':3')) {
        await panel.locator('.sf-review').getByRole('button', { name: 'Review patch' }).click()
        await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
        const decision = panel.getByRole('button', { name: 'Approve locally' })
        await decision.click()
        const confirmation = panel.locator('.cp-composer-prompt .sf-confirm')
        await expect(confirmation.locator('svg.li-agent-gate')).toHaveAttribute('data-illos-gate', 'wait')
        await expect(confirmation.getByRole('button', { name: 'Create local branch' })).toBeDisabled()
        await expect(confirmation.getByRole('button', { name: 'Go back' })).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(decision).toBeFocused()
        await decision.click()
        await confirmation.getByRole('button', { name: 'Finish question' }).click()
        await expect(editor).toBeFocused()
      }
      if (id.endsWith(':4')) {
        await expect(chat).toContainText('Local branch created')
        await expect(panel.locator('.cp-composer-prompt')).toBeEmpty()
        await expect(panel.getByRole('button', { name: 'Copy branch' })).toBeVisible()
        await expect(panel.getByRole('button', { name: 'Copy PR details' })).toHaveCount(0)
        await panel.getByRole('button', { name: /PR draft/ }).click()
        await expect(chat).toContainText(delivered.commit)
        await expect(panel).toContainText('No published PR confirmed')
        await expect(panel.getByRole('button', { name: 'Copy PR details' })).toBeVisible()
      }
      await expect(editor).toHaveText('Draft ' + (id.endsWith(':4') ? id : 'example-482:3'))
      await close()
    }
    await page.setViewportSize({ width: 390, height: 844 })
    review.title += ' with a long ticket title that must not push the window controls off the screen'
    await page.reload()
    await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
    await page.locator('.kg-explorer .kg-row').filter({ hasText: review.title }).click()
    await page.getByRole('button', { name: 'Open Review', exact: true }).click()
    await expect(header.getByRole('button', { name: 'Close chat' })).toBeInViewport()
    assert.ok(await header.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await expect(toggle).toHaveCount(0)
    await expect(chat).toBeVisible()
    await header.getByRole('button', { name: 'Open full page' }).click()
    await expect(chat).toBeVisible()
    await expect(toggle).toHaveCount(0)
    await header.getByRole('button', { name: 'Restore panel' }).click()
    await close()
    await page.getByRole('button', { name: 'New task' }).click()
    await expect(editor).toBeVisible()
    await checkIntakeContext('Add files and more')
    await expect(toggle).toHaveCount(0)
    await close()

    // Approval below only updates the intercepted fixture. No worker starts.
    const saved = structuredClone(review)
    review.title = review.specKit.request.title
    review.stage = 'specReview'
    review.specKit.approved = null
    review.specKit.review = ''
    review.patch = ''
    await page.reload()
    await expect(page.getByRole('button', { name: /Needs you/ })).toHaveCount(0)
    await dot('example-482:0').click()
    await checkIntakeContext('More options')
    await page.setViewportSize({ width: 1440, height: 900 })
    const intakePlan = chat.getByRole('region', { name: 'Plan', exact: true })
    const checklist = chat.getByRole('region', { name: 'Task review' })
    const prompt = panel.getByRole('group', { name: 'Plan approval' })
    const approve = prompt.getByRole('button', { name: 'Approve & start coding' })
    await expect(intakePlan).toContainText('monotonic clock')
    await expect(intakePlan).toContainText('src/search.ts')
    await expect(chat.getByRole('tab')).toHaveCount(0)
    await expect(
      chat.locator('.sf-plan [aria-expanded], .sf-plan select, .sf-plan [aria-haspopup="listbox"]'),
    ).toHaveCount(0)
    await expect(checklist).toBeVisible()
    await expect(panel.getByText('Draft v1')).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Discard run…' })).toHaveCount(0)
    await expect(panel).toHaveAttribute('aria-label', review.title)
    await expect(panel.getByRole('log')).toHaveCount(1)
    await expect(composer).toHaveCount(1)
    await expect(editor).toContainText('Draft example-482:3')
    await expect(approve).toBeDisabled()
    await editor.fill('')
    await expect(approve).toBeEnabled()
    await checkStage('Intake')
    await expect(prompt).toContainText('2/2 requirements')
    await expect(chat.getByRole('group', { name: 'Plan approval' })).toHaveCount(0)
    const checkPosition = async () => {
      const card = await prompt.boundingBox()
      const box = await composer.boundingBox()
      assert.ok(card && box && card.y + card.height <= box.y + 1 && box.y - card.y - card.height < 18)
      assert.ok(await prompt.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await expect(editor).toBeInViewport()
      await expect(approve).toBeInViewport({ ratio: 1 })
    }
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await checkPosition()
      await expect(checklist).toContainText('T002 Instrument')
      await expect(checklist.locator('.task-list-item')).toHaveCount(2)
      await expect(intakePlan).toBeVisible()
      assert.ok(await checklist.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await checkPosition()
      if (process.env.SPAN_QA_DIR && role === 'ic')
        await panel.screenshot({ path: process.env.SPAN_QA_DIR + '/intake-' + width + '.png' })
      const files = chat.getByRole('group', { name: 'Planning files' })
      assert.ok(await files.evaluate((el) => el.scrollWidth <= el.clientWidth))
      const specFile = files.getByRole('button', { name: 'spec.md', exact: true })
      await specFile.press('Enter')
      const reader = page.locator('dialog:modal')
      await expect(reader).toHaveAccessibleName('spec.md')
      await expect(reader.getByRole('combobox')).toHaveCount(0)
      await expect(reader.getByRole('tab')).toHaveCount(0)
      await reader.getByRole('button', { name: 'View changes' }).click()
      await expect(reader.locator('.ar-file-diff')).toContainText('FR-001')
      await reader.getByRole('button', { name: 'Requirement coverage' }).click()
      await expect(reader).toContainText('FR-001 · T001, T002')
      await expect(reader).toContainText('FR-002 · T002')
      await reader.getByRole('button', { name: 'Consistency analysis' }).click()
      await expect(reader.getByRole('region', { name: 'Consistency analysis' })).toContainText(
        'Verify the log payload explicitly',
      )
      await page.keyboard.press('Escape')
      await expect(reader).toHaveCount(0)
      await expect(specFile).toBeFocused()
      await expect(checklist).toBeVisible()
      await checkPosition()
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await header.getByRole('button', { name: 'Open full page' }).click()
    await expect(header.getByRole('button', { name: 'Restore panel' })).toBeVisible()
    await checkPosition()
    await editor.fill('Could we change the threshold?')
    await expect(approve).toBeDisabled()
    await expect(prompt).toContainText('Send or clear your draft')
    await expect(editor).toBeFocused()
    await editor.fill('')
    await header.getByRole('button', { name: 'Restore panel' }).click()
    await expect(approve).toBeEnabled()
    await expect(intakePlan).toBeVisible()
    const approvals = []
    await page.route('**/factory/runs/example-482/specification', async (route) => {
      approvals.push(route.request().postDataJSON())
      if (approvals.length === 1)
        return route.fulfill({ status: 409, json: { title: 'Review the latest revision.' } })
      Object.assign(review, saved)
      review.title = review.specKit.request.title
      review.stage = 'coding'
      review.patch = ''
      review.turns = [
        {
          role: 'coding',
          threadId: 'fixture',
          attempt: 0,
          started: Date.now(),
          elapsedMs: null,
          input: '',
          output: '',
          activity: [],
          canSteer: role === 'ic',
          preview: 'I’m adding the timer around the lookup so the callback receives only the elapsed time.',
        },
        {
          role: 'testing',
          testPlan: true,
          threadId: 'parallel-planner',
          attempt: 0,
          started: Date.now() + 1,
          elapsedMs: null,
          input: '',
          output: '',
          activity: [],
          preview: 'I’ll check the 250 ms boundary and verify that search terms stay private.',
        },
      ]
      return route.fulfill({ status: 202, json: board, headers: { ETag: '"2"' } })
    })
    await approve.click()
    await expect(prompt).toContainText('Review the latest revision.')
    await expect(intakePlan).toBeVisible()
    assert.deepEqual(approvals, [{ action: 'approve', revision: 1 }])
    await approve.click()
    await expect(prompt).toHaveCount(0)
    assert.deepEqual(approvals, Array(2).fill({ action: 'approve', revision: 1 }))
    await expect(toggle).toHaveCount(0)
    const dock = panel.locator('.sf-coding')
    await expect(chat).toContainText('I’m adding the timer')
    await expect(chat.locator('.sf-turn-label')).toHaveText(['Coding · Tasks approved'])
    await expect(chat).not.toContainText('Implementing changes')
    await expect(chat).not.toContainText('I’ll check the 250 ms boundary')
    await expect(chat.locator('[data-stage="testing"]')).toHaveCount(0)
    const checkProgress = async () => {
      await checkStage('Coding')
      await expect(composer.getByRole('button', { name: 'Stop run' })).toBeInViewport()
      await expect(editor).toBeInViewport()
      assert.ok(await header.evaluate((el) => el.scrollWidth <= el.clientWidth))
    }
    await checkProgress()
    await header.getByRole('button', { name: 'Open full page' }).click()
    for (const width of [692, 390]) {
      await page.setViewportSize({ width, height: 854 })
      await checkProgress()
      if (process.env.SPAN_QA_DIR && role === 'ic') {
        await panel.screenshot({ path: process.env.SPAN_QA_DIR + '/coding-' + width + '.png' })
        const input = await composer.boundingBox()
        assert.ok(input)
        await page.screenshot({
          path: process.env.SPAN_QA_DIR + '/composer-' + width + '.png',
          clip: {
            x: input.x,
            y: input.y - 52,
            width: input.width,
            height: input.height + 52,
          },
        })
      }
    }
    await header.getByRole('button', { name: 'Restore panel' }).click()
    await page.setViewportSize({ width: 1440, height: 900 })
    await composer.getByRole('button', { name: 'Stop run' }).click()
    await expect(panel.getByRole('group', { name: 'Cancel run' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Go back' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(composer.getByRole('button', { name: 'Stop run' })).toBeFocused()
    await header.getByRole('button', { name: 'Run history' }).click()
    await expect(track).toHaveCount(1)
    await expect(track.locator('[aria-current="step"]')).toHaveText('Coding')
    await expect(panel.getByRole('region', { name: 'Test plan' })).toContainText(
      'I’ll check the 250 ms boundary',
    )
    await expect(panel.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true')
    await header.getByRole('button', { name: 'Run history' }).click()
    review.turns[0].canSteer = true
    review.patch = sampleFactory(Date.now()).runs[0].patch
    review.turns[0].preview = 'Updated progress'
    stream.resolve()
    await expect(panel.getByRole('log')).toContainText('Updated progress')
    await expect(editor).toHaveAttribute('aria-placeholder', 'Guide this change…')
    await checkProgress()
    await expect(header.getByRole('button', { name: 'Full patch' })).toBeInViewport()
    await expect(composer.getByRole('button', { name: 'Send message' })).toHaveCount(0)
    await editor.fill('Keep timings private.')
    await expect(composer.getByRole('button', { name: 'Send message' })).toBeVisible()
    assert.equal(subscriptions, 1)
    review.turns.pop() // Finish the simulated parallel planning before the next fixture.
    review.turns[0] = {
      ...review.turns[0],
      elapsedMs: 4200,
      canSteer: false,
      output: 'Added timing.',
      changedFiles: { count: 1, paths: ['src/search.ts'] },
    }
    review.turns.push({
      ...review.turns[0],
      started: Date.now() + 100,
      discussion: true,
      changedFiles: undefined,
      output: 'Search terms stay private.',
    })
    review.stage = 'review'
    // The same visit is still open when the board catches up with a completed turn.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(panel.getByRole('button', { name: 'Use in Review' })).toBeVisible()
    await expect(editor).toContainText('Keep timings private.')
    await expect(panel.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await panel.getByRole('button', { name: 'Use in Review' }).click()
    await expect(editor).toBeFocused()
    await editor.fill('')
    await close()
    await page.reload()
    await dot('example-482:1').click()
    await expect(dock).toContainText('1 file · 12 tests passed')
    const codingFiles = panel.locator('.sf-agent-turn').first().locator('.sf-coding-files')
    const summary = codingFiles.getByRole('button', { name: 'Edited search.ts' })
    await expect(summary).toHaveAttribute('aria-expanded', 'false')
    await expect(summary).toContainText('+5-1')
    await expect(panel.locator('.sf-coding-files + .ar-tools')).toHaveCount(1)
    await summary.press('Enter')
    const searchFile = codingFiles.getByRole('button', { name: 'src/search.ts' })
    await expect(searchFile).toBeVisible()
    await searchFile.hover()
    await expect(codingFiles.locator('.ar-change-preview')).toContainText('performance.now()')
    await searchFile.click()
    const codeReader = page.locator('dialog:modal')
    await expect(codeReader).toHaveAccessibleName('src/search.ts')
    await expect(codeReader.locator('.ar-file-diff > div').first()).toContainText('6')
    await expect(codeReader.locator('[data-change="remove"]')).toContainText('return index.lookup(query)')
    await page.keyboard.press('Escape')
    await expect(searchFile).toBeFocused()
    await codingFiles.getByRole('button', { name: 'View changes' }).click()
    await expect(codeReader).toHaveAccessibleName('File changes')
    await expect(codeReader).toContainText('Slow search')
    await page.keyboard.press('Escape')
    await summary.press('Space')
    await expect(searchFile).toBeHidden()
    await expect(panel.locator('.sf-agent-turn').last().locator('.sf-coding-files')).toHaveCount(0)
    await expect(editor).toHaveAttribute('aria-placeholder', 'Ask a question or use /edit for a change…')
    await page.setViewportSize({ width: 390, height: 740 })
    await expect(dock).toBeInViewport()
    await expect(editor).toBeInViewport()
    assert.ok(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await dock.getByRole('button', { name: 'Open Review' }).click()
    await expect(panel).toHaveAttribute('aria-label', review.title)
    await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
    await close()
    Object.assign(review, {
      stage: 'failed',
      stoppedAt: 'coding',
      patch: '',
      error: 'Spec Kit did not complete the approved tasks.md checklist. Review the coding summary.',
    })
    review.turns = [
      {
        ...review.turns[0],
        changedFiles: undefined,
        output: 'T002 remains unchecked because local Node execution was denied.',
      },
    ]
    await page.reload()
    await dot('example-482:1').click()
    await expect(dock).toContainText('Verification blocked')
    await expect(dock).toContainText('No patch was saved.')
    await header.getByRole('button', { name: 'Run history' }).click()
    await expect(panel.getByRole('alert')).toHaveCount(1)
    await dock.getByRole('button', { name: 'Ask about this attempt' }).click()
    await expect(editor).toBeFocused()
    await expect(editor).toHaveAttribute('aria-placeholder', 'Ask about this attempt…')
    await close()
    const plan = {
      ...review.turns[0],
      role: 'testing',
      testPlan: true,
      threadId: 'tester',
      preview: undefined,
      output: 'Check the 250 ms boundary.\n\nUI recording: Not applicable. No browser entry point.',
      activity: [],
    }
    review.turns.push(plan)
    review.checks = ''
    const openTesting = async () => {
      await page.reload()
      await dot('example-482:2').click()
      if (review.stage === 'checking')
        await expect(chat.getByRole('button', { name: 'Running Node tests' })).toBeInViewport()
      else await expect(panel.locator('.sf-testing')).toBeInViewport()
      await expect(editor).toBeInViewport()
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
    }
    const captureTesting = async (name) => {
      if (process.env.SPAN_QA_DIR && role === 'ic')
        await panel.screenshot({
          path: process.env.SPAN_QA_DIR + '/testing-' + name + '.png',
          animations: 'disabled',
        })
    }
    await openTesting()
    await editor.fill('')
    await expect(dock).toContainText('Plan ready · No tests run')
    await expect(dock).toContainText('Coding stopped before a patch was available.')
    const disclose = header.getByRole('button', { name: 'Run history' })
    await expect(chat).not.toContainText(plan.output)
    await captureTesting('plan')
    await disclose.click()
    await expect(chat).toContainText(plan.output)
    await dock.getByRole('button', { name: 'Open Coding' }).click()
    await expect(panel).toHaveAttribute('aria-label', review.title)
    await close()
    const tool = { id: 'span-node_test', name: 'node_test', status: 'running', arguments: '{}', result: '' }
    const check = {
      ...plan,
      started: plan.started + 100,
      testPlan: false,
      output: '',
      elapsedMs: null,
      activity: [{ tool }],
    }
    Object.assign(review, {
      stage: 'checking',
      stoppedAt: undefined,
      patch: saved.patch,
      tree: 'saved',
      error: '',
      turns: [plan, check],
    })
    await openTesting()
    await checkStage('Testing')
    await expect(chat.locator('.sf-turn-label')).toHaveText(['Testing'])
    await expect(chat.locator('.sf-recording-note')).toHaveCount(0)
    // Live output is in the tool disclosure. The results card takes over on completion.
    const team = composer.locator('.cp-team')
    await expect(team).toContainText('1 running')
    await expect(chat.locator('.sf-test-results')).toHaveCount(0)
    await expect(chat).not.toContainText('Running tests…')
    await expect(chat).not.toContainText('Running automated tests')
    await expect(composer).not.toContainText('Waiting for Codex')
    await chat.getByRole('button', { name: 'Running Node tests' }).click()
    await expect(chat.locator('.ar-shell')).toContainText('node --test')
    await expect(chat).toContainText('Waiting for output')
    await captureTesting('running')
    await composer.getByRole('button', { name: 'Stop run' }).click()
    await expect(panel.getByRole('group', { name: 'Cancel run' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Go back' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(composer.getByRole('button', { name: 'Stop run' })).toBeFocused()
    await expect(editor).toHaveAttribute('aria-placeholder', 'Guide this check…')
    await editor.fill('Check the boundary')
    tool.status = 'completed'
    tool.result = 'Git patch check and node --test passed.\n# tests 7\n# pass 7\n# fail 0\n# skipped 0'
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(panel.locator('.cp-composer-prompt')).toBeEmpty()
    await expect(chat.locator('.sf-test-results')).toContainText('7 passed · 0 failed · 0 skipped')
    await expect(chat.locator('.sf-test-results')).toContainText('Git patch check passed')
    await expect(chat.locator('.sf-recording-note')).toContainText(
      'Screen recording not required by the test plan',
    )
    await chat.getByRole('button', { name: /Show test output/ }).click()
    await expect(chat.getByRole('button', { name: /Hide test output/ })).toBeVisible()
    await expect(chat.locator('.sf-test-output')).toContainText('# pass 7')
    await expect(chat).not.toContainText('Ran Node tests')
    await expect(chat.locator('.sf-test-results')).toHaveCount(1)
    await expect(editor).toContainText('Check the boundary')
    tool.status = 'interrupted'
    tool.result = 'not ok 1 - duration\nExpected no search text.\n# fail 1'
    Object.assign(check, { elapsedMs: 500, output: 'The privacy test failed.' })
    Object.assign(review, { stage: 'failed', stoppedAt: 'checking', error: 'The selected check failed.' })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(panel.getByRole('button', { name: 'Keep draft' })).toBeVisible()
    await expect(team).toContainText('1 error')
    await team.locator('.team-toggle').click()
    await expect(team).toContainText(review.error)
    await team.getByRole('button', { name: /Open chat · Testing.*Error/ }).click()
    await expect(header).toContainText('Testing')
    await expect(editor).toBeEmpty()
    await expect(team.locator('[data-state=error] canvas')).toHaveCSS('height', '17px')
    await team.getByRole('button', { name: 'Team chat' }).click()
    await team.locator('.team-toggle').click()
    await expect(editor).toContainText('Check the boundary')
    await expect(panel.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await panel.getByRole('button', { name: 'Keep draft' }).click()
    await editor.fill('')
    await close()
    await openTesting()
    await expect(panel.getByRole('alert')).toHaveCount(1)
    await expect(chat.locator('.sf-test-clue')).toContainText('Expected no search text.')
    await expect(chat.locator('.sf-test-results')).not.toContainText('Git patch check passed')
    await expect(chat).toContainText('1 test failed')
    await expect(chat).toContainText(check.output)
    await expect(editor).toHaveAttribute('aria-placeholder', 'Ask a question or request a rerun…')
    await composer.getByRole('button', { name: 'More options' }).click()
    const mention = page.getByRole('menuitem', { name: 'Mention ticket or repo' })
    await expect(mention).toBeInViewport()
    await expect(page.getByRole('menuitem', { name: 'Remove page context' })).toHaveCount(0)
    await mention.press('Escape')
    await captureTesting('failed')
    const requestRerun = dock.getByRole('button', { name: 'Request rerun' })
    await requestRerun.click()
    await expect(editor).toContainText('Rerun the selected checks on this patch.')
    await expect(requestRerun).toBeDisabled()
    await editor.fill('')
    await close()
    const items = ['node', 'git', 'browser'].map((id) => ({
      id,
      required: id !== 'browser',
      applicable: true,
      reason: 'Recorded check',
    }))
    const evidence = {
      tree: review.tree,
      plan: items,
      generation: 2,
      results: items.map((item) => ({
        id: item.id,
        status: item.required ? 'passed' : 'skipped',
        tree: review.tree,
        generation: 2,
        detail: item.reason,
        retries: 0,
        elapsedMs: 20,
      })),
    }
    Object.assign(review, { github: 'demo/widget', branch: 'span/' + review.id, baseBranch: 'main', featureHead: 'a'.repeat(40) })
    const result = { ...check, activity: [], output: 'Checked the boundary.', evidence, passedGeneration: 2 }
    Object.assign(review, {
      stage: 'review',
      error: '',
      stoppedAt: undefined,
      check: 'auto',
      checks: 'Required checks passed.',
      verification: { base: review.base, generation: 2, plan: items },
      turns: [plan, result, { ...result, role: 'review', started: result.started + 100, output: 'Ready.' }],
    })
    const reduced = role === 'em'
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await openTesting()
    await expect(chat).toContainText('2 required checks passed · Browser check skipped')
    await expect(chat.getByRole('button', { name: 'Verification details' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    await expect(chat).toContainText(result.output)
    await expect(dock).toContainText('Browser check skipped')
    await expect(dock).not.toContainText('2 required checks passed')
    await captureTesting('review')
    await dock.getByRole('button', { name: 'Open Review' }).click()
    await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
    const reviewPrompt = panel.locator('.cp-composer-prompt .sf-review')
    const branch = panel.getByRole('button', { name: 'Approve & create PR' })
    await checkStage('Review')
    await expect(chat.locator('.sf-turn-label')).toHaveText(['Testing', 'Review'])
    await expect(chat.locator('.sf-recording-note').first()).toContainText('Browser check skipped')
    await expect(reviewPrompt).toContainText('2 required checks passed · Browser check skipped')
    await expect(editor).toHaveAttribute('aria-placeholder', 'Ask about this review…')
    await expect(chat.locator('[data-stage="review"] .cp-question')).toHaveCount(0)
    await expect(chat.locator('[data-stage="testing"]')).not.toHaveCount(0)
    await expect(chat.locator('.sf-test-results + .ar-tools')).toHaveCount(1)
    await expect(branch).toBeInViewport()
    const patchSummary = panel.getByRole('button', { name: /1 file changed/ })
    const reviewReply = chat.locator('[data-stage="review"] .ar-reply').filter({ has: page.locator('.sf-patch') })
    // Check actual intermediate sizes, including the reverse transition and reduced motion.
    const checkResize = async (region, action) => {
      const samples = await region.evaluateHandle((el) => {
        const heights = new Set([el.offsetHeight])
        const observer = new ResizeObserver(() => heights.add(el.offsetHeight))
        observer.observe(el)
        return { heights, observer }
      })
      await action()
      await expect.poll(() => samples.evaluate(({ heights }) => heights.size)).toBeGreaterThan(1)
      await (await region.elementHandle()).waitForElementState('stable')
      const heights = await samples.evaluate(({ heights, observer }) => {
        observer.disconnect()
        return [...heights]
      })
      await samples.dispose()
      assert.ok(reduced ? heights.length === 2 : heights.length > 2, 'Review heights: ' + heights)
    }
    const checkCopyPosition = async () => {
      const copy = reviewReply.getByRole('button', { name: 'Copy response', exact: true })
      await expect(copy).toHaveCount(1)
      await expect.poll(async () => {
        const patchBox = await reviewReply.locator('.sf-patch').boundingBox()
        const copyBox = await copy.boundingBox()
        return copyBox.y >= patchBox.y + patchBox.height
      }, { message: 'Copy follows the entire review patch' }).toBe(true)
    }
    await expect(panel.getByRole('button', { name: 'Close details' })).toHaveCount(0)
    await expect(patchSummary).toHaveAttribute('aria-expanded', 'true')
    await expect(patchSummary).toContainText(review.base.slice(0, 9))
    await checkCopyPosition()
    const patchPanel = reviewReply.locator('.sf-patch')
    await checkResize(patchPanel, () => patchSummary.press('Enter'))
    await expect(patchSummary).toHaveAttribute('aria-expanded', 'false')
    await expect(patchSummary).toBeFocused()
    await expect(panel.getByLabel('Git diff')).toHaveCount(0)
    await expect(branch).toHaveCount(0)
    await checkCopyPosition()
    await checkResize(patchPanel, () => patchSummary.press('Space'))
    await expect(patchSummary).toHaveAttribute('aria-expanded', 'true')
    await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
    await expect(branch).toBeVisible()
    assert.ok(await reviewPrompt.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await composer.getByRole('button', { name: 'More options' }).click()
    await expect(page.getByRole('menuitem', { name: 'Remove page context' })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Mention ticket or repo' }).press('Escape')
    await reviewPrompt.getByRole('button', { name: 'Coverage' }).click()
    await expect(panel.getByRole('region', { name: 'Coverage review' })).toContainText('FR-001')
    await expect(panel.getByRole('tablist', { name: 'Run details' })).toHaveCount(0)
    await reviewPrompt.getByRole('button', { name: 'Review patch' }).click()
    await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
    await expect(panel.getByRole('tablist', { name: 'Run details' })).toHaveCount(0)
    await editor.fill('')
    const reviewDock = panel.locator('.cp-composer-prompt')
    await checkResize(reviewDock, () => branch.click())
    await expect(panel.getByRole('button', { name: 'Go back' })).toBeFocused()
    await checkResize(reviewDock, () => page.keyboard.press('Escape'))
    await expect(branch).toBeFocused()
    await branch.click()
    const confirm = panel.getByRole('button', { name: 'Push & create PR', exact: true })
    await expect(panel.locator('.sf-confirm')).toContainText('demo/widget')
    await expect(panel.locator('.sf-confirm')).toContainText('main')
    await expect(panel.locator('.sf-confirm')).toContainText(review.branch)
    await captureTesting('approve-pr')
    await expect(confirm).toBeEnabled()
    await editor.fill('Is the browser check necessary?')
    await expect(confirm).toBeDisabled()
    await editor.fill('')
    await expect(confirm).toBeEnabled()
    review.verification.generation++
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(panel.locator('.sf-confirm')).toContainText('Session changed')
    await expect(confirm).toBeDisabled()
    await panel.getByRole('button', { name: 'Go back' }).click()
    await expect(reviewPrompt).toContainText('Verification out of date')
    await expect(branch).toHaveCount(0)
    await expect(chat).toContainText('Previous evidence')
    await reviewPrompt.getByRole('button', { name: 'Open Testing' }).click()
    await expect(dock).toContainText('Verification out of date')
    await close()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    review.verification.generation--
    review.repairs = [{ from: 'verifying', feedback: 'Missing test', tree: 'old', summary: 'First patch' }]
    review.turns.push(...review.turns.map((turn) => ({ ...turn, attempt: 1 })))
    await page.reload()
    await dot('example-482:3').click()
    await expect(reviewPrompt).toContainText('Earlier review · Initial attempt')
    await expect(branch).toHaveCount(0)
    await header.getByRole('button', { name: 'Run history' }).click()
    await expect(panel.getByRole('tablist', { name: 'Run details' })).toHaveCount(0)
    await reviewPrompt.getByRole('button', { name: 'View latest patch' }).click()
    await expect(reviewPrompt).toContainText('Ready for review')
    await expect(branch).toBeVisible()
    await panel.getByRole('button', { name: 'Discard run…' }).click()
    await expect(panel.locator('.cp-composer-prompt .sf-confirm')).toContainText(
      'Your checkout stays unchanged.',
    )
    await panel.getByRole('button', { name: 'Go back' }).click()
    await expect(panel.getByRole('button', { name: 'Discard run…' })).toBeFocused()
    await close()
    // A previous installation may have separate read-only answers per stage.
    review.id = 'aabcf123-abcd-4cde-9abc-03ef35921571'
    review.branch = 'span/' + review.id
    review.triageChat = '11bcf123-abcd-4cde-9abc-03ef35921571'
    const older = 'aabcf123-abcd-8cde-9abc-03ef35921502'
    const answer = { tools: false, pending: false, spanMcp: true }
    history.set(review.triageChat, [
      {
        ...answer,
        text: 'Keep search terms private',
        reply: 'I’ll time each lookup.',
        sentAt: review.created,
      },
    ])
    history.set(older, [{ ...answer, text: 'Which checks ran?', reply: 'The boundary suite ran.' }])
    await page.goto(page.url().replace(/#.*$/, '#/commitments'))
    await page.reload()
    await page.getByRole('button', { name: 'Chat history' }).click()
    const taskRow = page.locator('.sf-sessions [data-conversation]').filter({ hasText: review.title })
    await expect(taskRow).toHaveCount(1)
    await expect(page.locator('.sf-sessions')).not.toContainText('Other chats')
    await taskRow.click()
    await expect(page).toHaveURL(/#\/factory$/)
    await expect(chat.getByText('Keep search terms private', { exact: true })).toHaveCount(1)
    await expect(chat.getByText('The boundary suite ran.', { exact: true })).toHaveCount(1)
    await expect(chat.locator('[data-stage="review"]').first()).toBeInViewport()
    await editor.fill('Question for this task')
    await page.reload()
    await expect(reviewPrompt).toContainText('Ready for review')
    await expect(editor).toHaveText('Question for this task')
    await expect(chat.getByText('The boundary suite ran.', { exact: true })).toHaveCount(1)
    await expect(chat.locator('[data-stage="review"]')).toHaveCount(2)
    const timeline = await chat.innerText()
    assert.ok(timeline.indexOf('Keep search terms private') < timeline.indexOf('Which checks ran?'))
    await editor.fill('')
    await page.clock.install()
    const delivering = {
      role: 'delivery',
      attempt: 1,
      threadId: 'branch',
      started: Date.now(),
      elapsedMs: null,
      activity: [],
      input: 'Internal delivery instructions',
      output: '',
    }
    review.stage = 'approving'
    review.turns.push(delivering)
    const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await refresh()
    await expect(chat).toContainText('I’m drafting release notes from the reviewed changes and test results.')
    await checkStage('Delivery')
    await expect(chat.locator('.sf-turn-label').last()).toHaveText('Delivery · Repair 1')
    await expect(panel).not.toContainText('Preparing the pull request draft')
    await expect(chat).not.toContainText('Internal delivery instructions')
    const idle = chat.getByText(/No new activity for a minute|Waiting for an update/)
    await expect(idle).toHaveCount(0)
    await page.clock.fastForward(61000)
    await expect(idle).toHaveCount(0)
    await page.clock.fastForward(61000)
    await expect(idle).toHaveCount(0)
    await expect(chat).toContainText('I’m drafting release notes from the reviewed changes and test results.')
    delivering.preview = 'Preparing notes for the timing change.'
    await refresh()
    await expect(chat).toContainText(delivering.preview)
    await expect(chat).not.toContainText(
      'I’m drafting release notes from the reviewed changes and test results.',
    )
    await captureTesting('delivery-progress')
    await expect(idle).toHaveCount(0)
    review.stage = 'review'
    delivering.elapsedMs = 5800
    delivering.output = 'Prepared release notes.'
    review.error = 'The local branch already exists.'
    await refresh()
    await expect(reviewPrompt).toContainText('Delivery failed')
    await expect(reviewPrompt).toContainText(review.error)
    await expect(reviewPrompt).toContainText('Preserve the existing branch')
    await expect(reviewPrompt).toContainText('span/' + review.id)
    await expect(chat.getByText(delivering.output, { exact: true })).toHaveCount(1)
    await expect(panel.getByRole('button', { name: 'Copy PR details' })).toHaveCount(0)
    await expect(branch).toHaveCount(0)
    await captureTesting('delivery-conflict')
    await reviewPrompt.getByRole('button', { name: 'Review patch to retry' }).click()
    await expect(panel.getByLabel('Git diff')).toContainText(review.patch.trim())
    await branch.click()
    const submissions = []
    await page.route('**/factory/runs/' + review.id + '/pull-requests', async (route) => {
      submissions.push(route.request().postDataJSON())
      Object.assign(review, { error: '', stage: 'approved', pullRequest: 74, commit: review.featureHead })
      board.version++
      await route.fulfill({ json: board, status: 202 })
    })
    await confirm.click()
    const link = panel.getByRole('link', { name: 'demo/widget#74' })
    await expect(link).toHaveAttribute('href', 'https://github.com/demo/widget/pull/74')
    await expect(panel).not.toContainText('No published PR confirmed')
    assert.deepEqual(submissions, [{ github: review.github, baseBranch: 'main', head: review.featureHead, tree: review.tree }])
    await captureTesting('published-pr')
    await page.reload()
    await expect(link).toBeVisible()
    await close()
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
