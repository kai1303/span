import { expect } from '@playwright/test'
import assert from 'node:assert/strict'

async function checkRename(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const heading = page.locator('.cp-head .cp-title')
  const input = page.getByRole('textbox', { name: 'Chat title' })
  await expect(heading).toHaveText('Initial question')
  await heading.press('Enter')
  await expect(input).toBeFocused()
  assert.deepEqual(await input.evaluate((el) => [el.selectionStart, el.selectionEnd]), [0, 16])
  await input.fill('   ')
  await expect(button('Save title')).toBeDisabled()
  await input.fill('🌿'.repeat(161))
  await expect(input).toHaveValue('🌿'.repeat(160))
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(input).toBeFocused()
  await input.press('Escape')
  await expect(heading).toBeFocused()
  await expect(heading).toHaveText('Initial question')
  const viewport = page.viewportSize()
  const theme = await page.evaluate(() => document.documentElement.dataset.theme)
  await page.setViewportSize({ width: 320, height: 660 })
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await heading.click()
  await expect(input).toBeInViewport({ ratio: 1 })
  await expect(button('Save title')).toBeInViewport({ ratio: 1 })
  await expect(button('Cancel rename')).toBeInViewport({ ratio: 1 })
  await button('Cancel rename').click()
  await expect(heading).toBeFocused()
  await page.evaluate((theme) => {
    if (theme) document.documentElement.dataset.theme = theme
    else delete document.documentElement.dataset.theme
  }, theme)
  await page.setViewportSize(viewport)

  const path = '**/agent-chats/*/title'
  await page.route(path, (route) => route.fulfill({ status: 503 }), { times: 1 })
  await heading.click()
  await input.fill('  Migration notes  ')
  await button('Save title').click()
  await expect(page.locator('.cp-head [role="alert"]')).toContainText('Try again')
  await expect(page.locator('.cp-window')).toHaveAttribute('aria-label', 'Initial question')
  await input.press('Enter')
  await expect(heading).toHaveText('Migration notes')
  await expect(heading).toBeFocused()

  const release = Promise.withResolvers()
  const pending = page.waitForRequest(path)
  await page.route(
    path,
    async (route) => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  await heading.click()
  await input.fill('Migration checklist')
  await button('Save title').click()
  await pending
  await button('Chat history').click()
  await page.getByRole('dialog', { name: 'Chat history' }).getByRole('button', { name: 'New chat' }).click()
  const saved = page.waitForResponse(path)
  release.resolve()
  assert.equal((await saved).status(), 204)
  await expect(page.locator('.cp-window')).toHaveAttribute('aria-label', 'New chat')
  await button('Chat history').click()
  const search = page.getByRole('searchbox', { name: 'Search conversations' })
  await expect(search).toBeFocused()
  await search.fill('CHECKLIST')
  await expect(page.locator('.sf-saved-chat')).toHaveCount(1)
  await expect(page.locator('.sf-saved-chat')).toHaveText('Migration checklist')
  await search.press('Enter')
  await expect(heading).toHaveText('Migration checklist')
}

export async function checkComposer(page, shot) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = page.getByRole('textbox', { name: 'Message', exact: true })
  const log = page.getByRole('log')
  const requests = []
  const release = Promise.withResolvers()
  const interrupt = Promise.withResolvers()
  const history = async (name) => {
    await button('Chat history').click()
    await page.getByRole('dialog', { name: 'Chat history' }).getByRole('button', { name }).click()
  }
  await page.route('**/answers', async (route) => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 1) await release.promise
    if (requests.length === 4) await interrupt.promise
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ text: 'Sample answer ' + requests.length }) + '\n{"done":true}\n',
    })
  })
  const quote = async (loc) => {
    const selected = await loc.evaluate((el) => {
      const selection = window.getSelection()
      selection.selectAllChildren(el)
      return selection.toString().trim()
    })
    await button('Quote in chat').click({ timeout: 4000 })
    await expect(page.locator('.cp-quote')).toHaveText(selected)
    return selected
  }
  const passage = await quote(page.locator('.blog-prose p').first())
  await field.fill('Initial question')
  await page.reload()
  await expect(field).toHaveText('Initial question')
  await expect(page.locator('.cp-quote')).toHaveText(passage)
  await field.evaluate((editor) => {
    const transfer = new DataTransfer()
    const png = atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    )
    transfer.items.add(
      new File([Uint8Array.from(png, (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }),
    )
    editor.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
    )
  })
  await expect(button('Preview image.png')).toBeVisible()
  await shot('composer-paste')
  await button('Send message').click()
  await expect.poll(() => requests.length).toBe(1)
  assert.equal(requests[0].quote, passage)
  assert.match(requests[0].images[0], /^data:image\/png;base64,/)
  assert.equal(requests[0].toolFiles, undefined)
  await field.fill('Follow up')
  await field.press('Enter')
  await field.fill('Cancel this')
  await button('Queue message').click()
  const queue = page.getByRole('region', { name: 'Message queue' })
  await expect(queue).toContainText('2 queued')
  await button('Cancel queued message').last().click()
  await button('Edit queued message').click()
  await page.getByRole('textbox', { name: 'Queued message' }).fill('Edited follow up')
  await button('Save queued message').click()
  await expect(queue).toContainText('Edited follow up')
  await field.fill('Keep in this chat')
  await shot('composer-queue')
  await history('New chat')
  await expect(field).toBeEmpty()
  await field.fill('Separate draft')
  assert.equal(requests.length, 1)
  release.resolve()
  await expect.poll(() => requests.length).toBe(2)
  assert.equal(requests[1].question, 'Edited follow up')
  assert.match(requests[1].history[0].answer, /Sample answer 1/)
  assert.equal(requests[1].images, undefined)
  await expect(field).toHaveText('Separate draft')
  await history(/Initial question/)
  await expect(log).toContainText('Sample answer 2')
  await expect(field).toHaveText('Keep in this chat')
  await checkRename(page)
  await page.reload()
  await expect(field).toHaveText('Keep in this chat')
  await expect(page.locator('.cp-head .cp-title')).toHaveText('Migration checklist')
  await expect(log).toContainText(passage)
  await expect(button('Preview image.png')).toHaveCount(0)
  await log.locator('.cp-message').first().hover()
  await expect(button('Edit question')).toHaveCount(0)
  await expect(button('Resend message')).toHaveCount(0)
  await field.press('ControlOrMeta+a')
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe('Keep in this chat')
  await page.keyboard.insertText('New follow-up')
  await expect(field).toHaveText('New follow-up')
  await expect(page.locator('.cp-compose .cp-attachment')).toBeVisible()
  await page.reload()
  await expect(field).toHaveText('New follow-up')
  await expect(page.locator('.cp-compose .cp-attachment')).toBeVisible()
  await button('Send message').click()
  await expect(log).toContainText('Sample answer 3')
  await expect(page.locator('.cp-head .cp-title')).toHaveText('Migration checklist')
  await expect(log.locator('.cp-question')).toHaveCount(3)
  await expect(log).toContainText('Initial question')
  await expect(field).toBeEmpty()
  assert.equal(requests[2].question, 'New follow-up')
  assert.equal(requests[2].history.at(-1).answer, 'Sample answer 2')
  assert.equal(requests[2].quote, undefined)
  await quote(log.locator('.ar-markdown p').last())
  await button('Remove quote').click()
  await history('New chat')
  await expect(field).toHaveText('Separate draft')
  assert.equal(requests.length, 3)
  await page.setViewportSize({ width: 390, height: 670 })
  await button('Send message').click()
  await expect.poll(() => requests.length).toBe(4)
  await field.fill('After interruption')
  await button('Queue message').click()
  await button('Stop response').click()
  await expect(log).toContainText('Response stopped.')
  await expect(button('Edit question')).toHaveCount(0)
  await expect(button('Resume queue')).toBeVisible()
  await expect(queue).toContainText('Paused')
  assert.equal(requests.length, 4)
  interrupt.resolve()
  await shot('composer-small')
  await button('Resume queue').click()
  await expect(log).toContainText('Sample answer 5')
  assert.equal(requests.length, 5)
  await button('Expand composer').click()
  await expect(field).toBeFocused()
  await expect.poll(async () => (await field.boundingBox()).height).toBeGreaterThan(140)
  await page.mouse.move(10, 10)
  await field.press('Escape')
  await expect(button('Expand composer')).toBeVisible()
  const add = async (name) => {
    await button('Add files and more').click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  await add('Add context')
  const dialog = page.getByRole('dialog', { name: 'Add context' })
  await dialog.getByRole('searchbox').fill('Meta')
  await dialog.getByRole('checkbox').first().check()
  await dialog.getByRole('searchbox').fill('Stripe')
  await dialog.getByRole('checkbox').first().check()
  await shot('composer-sources')
  await button('Done').click()
  await button('Remove context').click()
  await expect(page.locator('.cp-attachment')).toHaveCount(2)
  await field.fill('Compare these')
  const paste = async (text) =>
    field.evaluate((el, text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, text)
  await field.press('End')
  await paste('const ready = true\nconsole.log("status")')
  await expect(field.locator('.cp-code .ar-code-token--string')).toBeVisible()
  await button('Expand composer').click()
  await expect.poll(async () => (await field.boundingBox()).height).toBeGreaterThan(225)
  await shot('composer-code')
  await page.reload()
  await expect(page.locator('.cp-attachment')).toHaveCount(2)
  await expect(field.locator('.cp-code')).toContainText('const ready')
  await button('Send message').click()
  await expect(log).toContainText('Sample answer 6')
  assert.match(requests[5].question, /```javascript\nconst ready/)
  assert.equal(requests[5].context, undefined)
  assert.equal(requests[5].spanMcp, undefined)
  assert.equal(requests[5].sources.length, 2)
  for (const source of requests[5].sources) assert.match(source.text, /live migration/)
  await expect(log.getByRole('group', { name: 'JavaScript code block' })).toBeVisible()
  await shot('composer-sent-code')
  await page.reload()
  await expect(log.getByRole('group', { name: 'JavaScript code block' })).toBeVisible()
  await expect(log.locator('.cp-message').last().locator('a[href*="blogs?article="]')).toHaveCount(2)
  await add('Code block')
  await page.keyboard.type('def hello():')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('return 42')
  await expect(field.locator('.cp-code')).toHaveText('def hello():\n  return 42', { useInnerText: false })
  assert.match(await field.locator('.cp-code').textContent(), /\n  return 42/)
  await page.keyboard.press('Shift+Tab')
  assert.match(await field.locator('.cp-code').textContent(), /\nreturn 42/)
  await field.press('Control+Enter')
  await expect(log).toContainText('Sample answer 7')
  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() {
        window.recognition = this
      }
      stop() {
        this.onresult({ results: [{ 0: { transcript: 'one test' }, isFinal: true }] })
        this.onend()
      }
      abort() {
        window.aborted = true
      }
    }
  })
  await field.fill('I have')
  await field.press('End')
  await button('Dictate').click()
  await button('Start dictation').click()
  await button('Stop dictation').click()
  await expect(field).toHaveText('I have one test')
  await button('Dictate').click()
  await button('Start dictation').click()
  await history('New chat')
  assert.equal(await page.evaluate(() => window.aborted), true)
  await page.evaluate(() => window.recognition.stop())
  await expect(field).toBeEmpty()
  assert.equal(requests.length, 7)
  const selected = { agent: 'codex', name: 'architecture-review', id: 'a'.repeat(64) }
  await page.route('**/agents/codex/skills', (route) =>
    route.fulfill({
      json: [
        {
          ...selected,
          description: 'Evaluate design choices, boundaries and failure modes.',
          origin: 'Personal',
        },
        {
          agent: 'codex',
          name: 'docs',
          id: 'b'.repeat(64),
          description: 'Draft documentation with short, runnable examples.',
          origin: 'System',
        },
      ],
    }),
  )
  await add('Agent skills')
  const skills = page.getByRole('dialog', { name: 'Codex skills' })
  await expect(skills).toContainText('architecture-review')
  await expect(skills).toHaveCSS('opacity', '1')
  await shot('composer-skills')
  await skills.getByRole('searchbox').fill('failure modes')
  await skills.getByRole('searchbox').press('Enter')
  await expect(button('Change skill')).toHaveText(selected.name)
  await page.reload()
  await expect(button('Change skill')).toHaveText(selected.name)
  await field.fill('Review the design')
  const switchAgent = async (label) => {
    await page.locator('.cp-actions .wa-picker').click()
    await expect(page.getByRole('option')).toHaveText(['Codex', 'Claude Code'])
    await page.getByRole('option', { name: label }).click({ timeout: 2500 })
  }
  const model = page.locator('.cp-actions .wa-model')
  async function selectModel(label) {
    await model.click()
    await page.getByRole('option', { name: label, exact: true }).click()
  }
  assert.equal(requests[0].model, undefined)
  await selectModel('Fixture Small')
  await expect(model).toHaveText('Fixture Small')
  await switchAgent('Claude Code')
  await expect(model).toHaveText('Default')
  await selectModel('Sonnet')
  await expect(button('Send message')).toBeDisabled()
  await switchAgent('Codex')
  await expect(model).toHaveText('Fixture Small')
  await expect(page.locator('.ds-single .ds-menu-row')).toHaveCount(0)
  await shot('composer-selected-skill')
  await button('Send message').click()
  await expect(log).toContainText('Sample answer 8')
  assert.deepEqual(requests[7].skill, selected)
  assert.equal(requests[7].model, 'fixture-small')
  await expect(button('Change skill')).toHaveCount(0)
  await page.reload()
  await expect(log).toContainText('Skill · architecture-review')
  await expect(model).toHaveText('Fixture Small')
  await selectModel('Default · Fixture')
  await log.locator('.cp-message').last().hover()
  await expect(button('Edit question')).toHaveCount(0)
  await expect(button('Change skill')).toHaveCount(0)
  await field.fill('Follow up without a skill')
  await button('Send message').click()
  await expect(log).toContainText('Sample answer 9')
  assert.equal(requests[8].skill, undefined)
  assert.equal(requests[8].model, undefined)
  const picker = page.locator('.cp-actions .wa-picker')
  let catalog = [{ id: 'claude', installed: true, connected: true, tools: false }]
  let checking = true
  await page.route('**/agents', (route) => {
    if (checking) {
      checking = false
      return route.fulfill({ json: [{ id: 'claude', installed: true, checking: true, connected: false }] })
    }
    return catalog ? route.fulfill({ json: catalog }) : route.fulfill({ status: 503 })
  })
  await page.evaluate(() => localStorage.setItem('workspace.ic.default-agent.v1', 'gemini'))
  await page.reload()
  await expect(picker).toHaveText('Claude Code')
  await expect(model).toHaveText('Sonnet')
  await field.fill('Only connected agents')
  await button('Send message').click()
  await expect(log).toContainText('Sample answer 10')
  assert.equal(requests[9].agent, 'claude')
  assert.equal(requests[9].model, 'sonnet')
  assert.equal(await page.evaluate(() => localStorage.getItem('workspace.ic.default-agent.v1')), 'gemini')
  catalog = []
  await page.reload()
  await expect(page.getByRole('link', { name: 'Connect agent' })).toHaveAttribute(
    'href',
    '/?role=ic#/integrations',
  )
  await field.fill('Keep this draft')
  await field.press('Enter')
  await expect(field).toHaveText('Keep this draft')
  await expect(button('Send message')).toBeDisabled()
  await shot('composer-no-agents')
  catalog = undefined
  await page.reload()
  await expect(button('Retry agents')).toBeVisible()
  await expect(button('Send message')).toBeDisabled()
  catalog = [{ id: 'codex', installed: true, connected: true, tools: true }]
  await button('Retry agents').click()
  await expect(picker).toHaveText('Codex')
  await expect(field).toHaveText('Keep this draft')
  await expect(button('Send message')).toBeEnabled()
  await selectModel('Fixture Small')
  await page.route('**/agents/codex/models', (route) =>
    route.fulfill({ json: [{ id: 'fixture', label: 'Fixture', default: true }] }),
  )
  await page.reload()
  await expect(page.locator('.blog-prose')).toBeVisible()
  await expect(field).toHaveText('Keep this draft')
  await expect(model).toHaveText('Unavailable')
  await expect(button('Send message')).toBeDisabled()
  await selectModel('Default · Fixture')
  await expect(button('Send message')).toBeEnabled()
  assert.equal(requests.length, 10)

  const title = 'Review migration plan and list remaining deployment risks for production'
  await history('New chat')
  await field.fill(title + '  ')
  await field.press('Shift+Enter')
  await page.keyboard.insertText('Details')
  const saved = page.waitForResponse(
    (r) => r.url().includes('/turns/') && r.status() === 204 && r.request().postDataJSON()?.pending === false,
  )
  await button('Send message').click()
  await saved
  async function checkAutomaticTitle() {
    await expect(page.locator('.cp-head .cp-title')).toHaveText(title)
    await button('Chat history').click()
    const search = page.getByRole('searchbox', { name: 'Search conversations' })
    await search.fill('production')
    await expect(page.getByRole('dialog', { name: 'Chat history' }).getByRole('button', { name: title, exact: true })).toBeVisible()
    await search.fill('')
    await search.press('Escape')
  }
  await checkAutomaticTitle()
  await page.reload()
  await checkAutomaticTitle()
  console.log('Composer passed')
}
