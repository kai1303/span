import { mockAgent } from './agent-browser-fixture.mjs'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

await isolatedWorkspace(async () => {
  const target = 'http://127.0.0.1:5188'
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port: 5317,
      strictPort: true,
      proxy: { '/api': { target, changeOrigin: true, headers: { Origin: target } } },
    },
  })
  const browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  })
  try {
    for (const [role, space, project, width] of [
      ['em', 'example', 'migrate', 1366],
      ['ic', 'ic-example', 'search', 390],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height: 844 },
        reducedMotion: role === 'ic' ? 'reduce' : 'no-preference',
      })
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('pageerror', (err) => errors.push(String(err)))
      const root = '/api/v1/workspaces/' + space
      const load = async () => (await fetch(target + root)).json()
      let prompts = 0
      let update
      let fileTurns = 0
      if (process.env.LIVE_MCP && role === 'ic') {
        await page.close()
        continue
      }
      await page.route('**/answers', async (route) => {
        const input = route.request().postDataJSON()
        if (input.toolFiles) {
          assert.equal(input.spanMcp, undefined)
          assert.deepEqual(input.toolFiles, [{ path: 'check.txt', content: 'Check staging' }])
          fileTurns++
          return route.fulfill({
            contentType: 'application/x-ndjson',
            body: '{"text":"File received"}\n{"done":true}\n',
          })
        }
        assert.equal(input.spanMcp, true)
        assert.ok(!input.toolFiles)
        prompts++
        if (process.env.LIVE_MCP) return route.continue()
        const text = update
          ? 'Review these changes before saving.'
          : 'Review the proposed task before saving.'
        const event = {
          tool: {
            id: 'span-1',
            name: update?.kind
              ? 'span_draft_record_update'
              : update
                ? 'span_draft_task_update'
                : 'span_draft_task',
            status: 'completed',
            arguments: '',
            outcome: 'success',
            result: 'Prepared for review',
            mcp_logo_host: 'Span',
          },
          recordUpdate: update?.kind ? update : undefined,
          taskUpdate: update?.kind ? undefined : update,
          taskDraft: update
            ? undefined
            : {
                title: 'Verify the rollback plan',
                body: '- Test on staging\n- Record the outcome',
                projectId: project,
                status: 'Backlog',
              },
        }
        await route.fulfill({
          contentType: 'application/x-ndjson',
          body: [
            {
              commentary: {
                id: 'note',
                phase: 'commentary',
                status: 'complete',
                text: 'Checking the task in Span.',
              },
            },
            { tool: { ...event.tool, id: 'search', name: 'span_search', result: '1 matching record' } },
            { tool: { ...event.tool, id: 'record', name: 'span_get_record', result: 'Record retrieved' } },
            { tool: { ...event.tool, status: 'running', outcome: undefined, result: undefined } },
            event,
            { text },
            { done: true },
          ]
            .map((row) => JSON.stringify(row) + '\n')
            .join(''),
        })
      })
      const button = (name) => page.getByRole('button', { name, exact: true })
      if (!process.env.LIVE_MCP) await mockAgent(page)
      await page.goto('http://127.0.0.1:5317/?example&role=' + role + '#/projects/' + project)
      await button('Agent').click()
      const before = await load()
      const field = page.getByRole('textbox', { name: 'Message', exact: true })
      const more = button('Add files and more')
      const option = (name) => page.getByRole('menuitem', { name, exact: true })
      const capture = async (name) => {
        if (process.env.CAPTURE)
          await page.locator('.cp-window').screenshot({
            path: process.env.CAPTURE + '/' + role + '-' + name + '.png',
            animations: 'disabled',
          })
      }
      await expect(button('Span MCP')).toHaveCount(0)
      await expect(button('Tools')).toHaveCount(0)
      await capture('composer')
      await more.press('Enter')
      await expect(option('Span MCP')).toHaveCount(0)
      await expect(option('Attach files')).toBeVisible()
      await expect(option('File tools')).toHaveCount(0)
      await capture('menu')
      await page.keyboard.press('Escape')
      await expect(more).toBeFocused()
      await field.fill(
        'Find this project and draft a task called "Verify the rollback plan" with two bullets "Test on staging" and "Record the outcome".',
      )
      if (process.env.CAPTURE)
        await page.screenshot({ path: process.env.CAPTURE + '/' + role + '-mcp.png', animations: 'disabled' })
      await button('Send message').click()
      const draft = button('Review task')
      await expect(draft).toBeVisible({ timeout: process.env.LIVE_MCP ? 95000 : 5000 })
      await expect(page.getByText('Span MCP', { exact: true })).toHaveCount(0)
      await field.fill('Unsent follow-up')
      if (process.env.CAPTURE)
        await page.screenshot({
          path: process.env.CAPTURE + '/' + role + '-agent.png',
          animations: 'disabled',
        })
      await draft.click()
      const dialog = page.getByRole('dialog', { name: 'New task' })
      const title = dialog.getByLabel('Task title')
      await expect(title).toHaveValue('Verify the rollback plan')
      await expect(dialog.getByLabel('Task description')).toContainText('Test on staging')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(field).toContainText('Unsent follow-up')
      assert.equal((await load()).revision, before.revision)
      await draft.click()
      await title.fill('Review rollback with QA')
      if (process.env.CAPTURE)
        await page.screenshot({
          path: process.env.CAPTURE + '/' + role + '-draft.png',
          animations: 'disabled',
        })
      await dialog.getByRole('button', { name: 'Create task', exact: true }).click()
      await expect(dialog).toHaveCount(0)
      const after = await load()
      assert.equal(after.revision, before.revision + 1)
      const saved = after.data.items.find((item) => item.title === 'Review rollback with QA')
      assert.equal(saved.projectId, project)
      assert.match(saved.body, /Record the outcome/)
      const patch = { status: 'In Progress', priority: 'High', target: '2027-01-15' }
      update = { workspace: space, id: saved.id, revision: after.revision, patch }
      await field.fill(
        'Move the existing task "Review rollback with QA" to In Progress, set priority to High and set the due date to January 15, 2027.',
      )
      await button('Send message').click()
      const review = button('Review changes')
      await expect(review).toBeVisible({ timeout: process.env.LIVE_MCP ? 95000 : 5000 })
      const activity = button('Agent activity').last()
      await expect(activity).toHaveAttribute('aria-expanded', 'false')
      await expect(page.locator('.ar-tool-toggle')).toHaveCount(0)
      await expect(page.getByText('Checking the task in Span.')).toHaveCount(0)
      if (process.env.CAPTURE) await page.waitForTimeout(1600) // Let the final words finish fading in.
      await capture('proposed')
      await activity.click()
      if (!process.env.LIVE_MCP) {
        await expect(page.getByText('Checking the task in Span.')).toBeVisible()
        const group = button('Ran 3 tools')
        await group.click()
        await expect(button('Searched Span')).toBeVisible()
        await expect(button('Read a Span record')).toBeVisible()
        const draft = button('Drafted task changes')
        await draft.click()
        const output = page.getByRole('region', { name: 'Tool output' })
        await expect(output).toContainText('Prepared for review')
        await expect(page.getByText(/Check important details/)).toHaveCount(0)
        await page.waitForTimeout(500) // Allow nested disclosure and scroll animations to settle.
        await expect(activity).toBeInViewport({ ratio: 1 })
        await expect(review).toBeInViewport({ ratio: 1 })
        await expect(output).toBeInViewport({ ratio: 1 })
        await capture('expanded')
        await group.click()
        await expect(output).toBeHidden()
        await group.click()
        await expect(draft).toHaveAttribute('aria-expanded', 'true')
        await button('Open full page').click()
        await expect(output).toBeInViewport({ ratio: 1 })
        await button('Restore panel').click()
        await expect(review).toBeInViewport({ ratio: 1 })
      }
      await activity.click()
      await expect(button('Ran 3 tools')).toBeHidden()
      await field.fill('Unsent question')
      await review.click()
      const preview = page.getByRole('dialog', { name: 'Review task changes' })
      await expect(preview).toContainText(saved.title)
      for (const value of ['Backlog', ...Object.values(patch)]) await expect(preview).toContainText(value)
      await expect(preview.getByRole('button', { name: 'Cancel' })).toBeFocused()
      if (process.env.CAPTURE)
        await preview.screenshot({
          path: process.env.CAPTURE + '/' + role + '-update.png',
          animations: 'disabled',
        })
      await page.keyboard.press('Escape')
      await expect(preview).toHaveCount(0)
      await expect(field).toContainText('Unsent question')
      assert.equal((await load()).revision, after.revision)
      await review.click()
      const saving = page.waitForRequest(
        (r) => r.method() === 'PUT' && r.url().endsWith('/tasks/' + saved.id),
      )
      await preview.getByRole('button', { name: 'Save changes' }).click()
      assert.equal((await saving).headers()['if-match'], '"' + after.revision + '"')
      await expect(preview).toHaveCount(0)
      await expect(review).toHaveCount(0)
      await expect(page.getByText('Changes applied', { exact: true })).toBeVisible()
      const changed = await load()
      assert.equal(changed.revision, after.revision + 1)
      const current = changed.data.items.find((item) => item.id === saved.id)
      assert.deepEqual(current, { ...saved, ...patch, updated: current.updated })
      assert.equal(prompts, 2)
      if (!process.env.LIVE_MCP) {
        update = { ...update, revision: changed.revision, patch: { title: 'Verify progress' } }
        await field.fill('Rename this task to Verify progress')
        await button('Send message').click()
        await review.click()
        await expect(preview).toContainText('Verify progress')
        const external = await fetch(target + root + '/tasks/' + saved.id, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', 'if-match': '"' + changed.revision + '"' },
          body: JSON.stringify({ title: 'Edited elsewhere' }),
        })
        assert.equal(external.status, 200)
        await preview.getByRole('button', { name: 'Save changes' }).click()
        await expect(preview.getByText('Workspace changed. Ask for a fresh preview.')).toBeVisible()
        await expect(preview.getByRole('button', { name: 'Save changes' })).toBeDisabled()
        await preview.getByRole('button', { name: 'Cancel' }).click()
        const latest = await load()
        assert.equal(latest.revision, changed.revision + 1)
        assert.equal(latest.data.items.find((item) => item.id === saved.id).title, 'Edited elsewhere')
        update = {
          workspace: space,
          id: project,
          kind: 'project',
          revision: latest.revision,
          patch: { title: 'Revised project' },
        }
        await field.fill('Rename this project to Revised project')
        await button('Send message').click()
        await expect(review).toHaveCount(1)
        await review.last().click()
        const recordReview = page.getByRole('dialog', { name: 'Review record changes' })
        await expect(recordReview).toContainText(update.patch.title)
        assert.equal((await load()).revision, latest.revision)
        await recordReview.getByRole('button', { name: 'Save changes' }).click()
        await expect(recordReview).toHaveCount(0)
        const renamed = await load()
        assert.equal(renamed.revision, latest.revision + 1)
        assert.equal(renamed.data.items.find((r) => r.id === project).title, update.patch.title)
        await more.click()
        const picker = page.waitForEvent('filechooser')
        await option('Attach files').click()
        await (
          await picker
        ).setFiles({ name: 'check.txt', mimeType: 'text/plain', buffer: Buffer.from('Check staging') })
        await expect(page.getByText(/Codex works on text copies/)).toBeVisible()
        await field.fill('Read the file')
        await button('Send message').click()
        await expect(page.getByText('File received', { exact: true })).toBeVisible()
        assert.equal(fileTurns, 1)
      }
      assert.deepEqual(errors, [])
      await page.close()
      console.log(role, 'draft, cancel, edit, preview and update passed')
    }
  } finally {
    await browser.close()
    await server.close()
  }
})
