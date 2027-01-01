import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { isolatedWorkspace } from './rest-fixture.mjs'

// Check the exact JSON arriving on the CLI's stdin without contacting a model.
const bin = await mkdtemp(join(tmpdir(), 'span-graph-'))
const previous = process.env.PATH
try {
  await writeFile(
    join(bin, 'claude'),
    `#!/usr/bin/env node
if (process.argv.slice(2).join(' ') === 'auth status --json') {
  console.log(JSON.stringify({ loggedIn: true }))
  process.exit(0)
}
const { instructions, request } = JSON.parse(require('fs').readFileSync(0, 'utf8'))
if (request.question === 'What page am I on?') {
  const {page, currentView, summary} = request.context
  const result = 'You are on ' + page + ' in ' + currentView.layout + ' view. The graph shows ' + summary.displayedNodes + ' nodes and ' + summary.displayedLinks + ' links.'
  console.log(JSON.stringify({type:'result',subtype:'success',result}))
  process.exit(0)
}
if (request.question.startsWith('Investigate this node')) {
  const {currentRecord,graphTrace}=request.context
  if (currentRecord.title!=='Ledger' || graphTrace.origin.title!=='Ledger') process.exit(1)
  if (!graphTrace.path.some(link=>link.from.title==='Payment gateway' && link.to.title==='Ledger')) process.exit(1)
  console.log(JSON.stringify({type:'result',subtype:'success',result:'Verified Ledger connections'}))
  process.exit(0)
}
if (request.question.startsWith('Explain the selected path')) {
  const {origin,destination,path}=request.context.graphTrace
  if (path.length!==2 || path.some(e=>e.relation!=='ownedBy'||e.to.title!=='Leo Tran')) process.exit(1)
  console.log(JSON.stringify({type:'result',subtype:'success',result:'Trace verified '+origin.title+' and '+destination.title}))
  process.exit(0)
}
if (request.question.startsWith('Reading check')) {
  if (!instructions.includes('currentRecord first')) process.exit(1)
  const label = request.context?.currentRecord?.title ?? request.context?.selection ?? 'Detached'
  console.log(JSON.stringify({type:'result',subtype:'success',result:'Reading '+label}))
  process.exit(0)
}
const {currentRecord, records, relationships} = request.context
const nodes = [currentRecord, ...records]
function follow(from, relation) {
  const edge = relationships.find(e => e.from === from.node && e.relation === relation)
  return nodes.find(row => row.node === edge.to)
}
if (!instructions.includes('intermediate records')) process.exit(1)
const project = follow(currentRecord, 'inProject')
const objective = follow(project, 'supports')
const owner = follow(project, 'ownedBy')
console.log(JSON.stringify({type:'result',subtype:'success',result:[project.title,objective.title,owner.title].join(' / ')}))
`,
    { mode: 0o700 },
  )
  process.env.PATH = bin + ':' + previous
  await isolatedWorkspace(async () => {
    const server = await preview({
      preview: {
        host: '127.0.0.1',
        port: 5297,
        strictPort: true,
        proxy: {
          '/api': {
            target: 'http://127.0.0.1:5188',
            changeOrigin: true,
            headers: { Origin: 'http://127.0.0.1:5188' },
          },
        },
      },
    })
    const browser = await chromium.launch({
      executablePath:
        process.env.BRAVE_PATH ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    })
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
      const errors = [],
        requests = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.addInitScript(() => localStorage.setItem('workspace.default-agent.v1', 'claude'))
      await page.route('**/answers', (route) => {
        const body = route.request().postDataJSON()
        requests.push(body)
        return body.agent === 'claude' ? route.continue() : route.abort()
      })
      page.setDefaultTimeout(6000)
      await page.route('**/example/imports', (route) => {
        const data = route.request().postDataJSON()
        const body = Array.from(
          { length: 130 },
          (_, i) => 'Section ' + i + ' explains the release procedure.',
        ).join('\n\n')
        data.items.push({ ...draftItem('document'), id: 'guide', title: 'Release guide', body })
        return route.continue({ postData: JSON.stringify(data) })
      })
      await page.goto('http://127.0.0.1:5297/?example&role=em#/tasks/review')
      const button = (name) => page.getByRole('button', { name, exact: true })
      await expect(button('Project, Payment migration')).toBeVisible()
      await page.keyboard.press('Control+j')
      await button('Trace links').click()
      await button('Send message').click()
      const log = page.getByRole('log')
      await expect(log).toContainText('Objective · Reduce checkout failures')
      assert.equal(requests.length, 0)
      if (process.env.CAPTURE)
        await page.screenshot({ path: join(process.env.CAPTURE, 'span-graph.png'), animations: 'disabled' })
      await page
        .getByRole('textbox', { name: 'Message' })
        .fill('Which objective does this support and who owns the project?')
      await button('Send message').click()
      await expect(log).toContainText('Payment migration / Reduce checkout failures / Leo Tran')
      assert.equal(requests.length, 1)
      assert.equal(requests[0].context.relationships.length, 3)
      const field = page.getByRole('textbox', { name: 'Message', exact: true })
      const ask = async (keepPreview = false) => {
        const before = requests.length
        await field.fill('Reading check ' + before)
        // Clicking outside a corner preview dismisses it before the message is sent.
        if (keepPreview) await field.press('Enter')
        else await button('Send message').click()
        await expect.poll(() => requests.length).toBe(before + 1)
        await expect(button('Send message')).toBeVisible()
        const context = requests[before].context
        const label = context?.currentRecord?.title ?? context?.selection ?? 'Detached'
        await expect(log.locator('.ar-markdown').last()).toContainText('Reading ' + label)
        const plainReply = log.locator('.ar-reply').last()
        await expect(plainReply.getByRole('button', { name: 'Agent activity' })).toHaveCount(0)
        await expect(plainReply).not.toContainText('Worked for')
        return requests[before]
      }
      const go = async (path) => {
        await page.evaluate((path) => {
          location.hash = '/' + path
        }, path)
        await expect(page.locator('.cp-compose .cp-attachment')).toBeVisible()
      }
      // Navigate in one chat. No prior answers should leak through a filter or record switch.
      await go('tasks')
      const search = page.getByLabel('Search this list')
      await search.fill('Review API proposal')
      const list = await ask()
      assert.equal(list.context.currentView.layout, 'List')
      assert.equal(list.context.currentView.matchingRecords, 1)
      assert.equal(list.context.records[0].title, 'Review API proposal')
      assert.equal(list.context.records[0].onScreen, true)
      assert.deepEqual(list.history, [])
      assert.ok((await ask()).history.length > 0)
      await page.getByRole('tab', { name: 'Board', exact: true }).click()
      const board = await ask()
      assert.equal(board.context.currentView.layout, 'Board')
      assert.deepEqual(board.history, [])
      await page.getByRole('tab', { name: 'Timeline', exact: true }).click()
      assert.equal((await ask()).context.currentView.layout, 'Timeline')
      await page.getByRole('tab', { name: 'List', exact: true }).click()
      await search.fill('impossible-filter-xyz')
      const empty = await ask()
      assert.deepEqual(empty.context.records, [])
      assert.equal(empty.context.currentView.matchingRecords, 0)
      assert.deepEqual(empty.history, [])
      await search.fill('Review API proposal')
      await page.keyboard.press('Control+j')
      await page.locator('[data-record-row="review"] [data-row-title]').click()
      const preview = page.locator('dialog[data-size=corner]')
      await expect(preview).toBeVisible()
      await page.keyboard.press('Control+j')
      await expect(field).toBeVisible()
      await expect(page.locator('.cp-compose .cp-attachment')).toContainText('Review API proposal')
      const focused = await ask(true)
      assert.equal(focused.context.currentView.surface, 'preview')
      assert.equal(focused.context.currentRecord.href, '#/tasks/review')
      assert.deepEqual(focused.history, [])
      await expect
        .poll(
          async () =>
            (await page.locator('.cp-window').boundingBox()).x +
            (await page.locator('.cp-window').boundingBox()).width,
        )
        .toBeLessThan((await preview.boundingBox()).x)
      if (process.env.CAPTURE)
        await page.screenshot({ path: join(process.env.CAPTURE, 'view.png'), animations: 'disabled' })
      await preview.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(page.locator('.cp-compose .cp-attachment')).toContainText('My tasks')
      await go('inbox')
      const notification = page.locator('[data-inbox-id]').first()
      const selected = await notification.getAttribute('data-inbox-id')
      await notification.click()
      const inbox = await ask()
      assert.equal(inbox.context.currentView.surface, 'inbox')
      assert.ok(inbox.context.currentRecord.href.endsWith('/' + selected))
      await go('metrics?view=dora')
      await expect(page.locator('.cp-compose .cp-attachment')).toContainText('DORA')
      const dora = await ask()
      assert.equal(dora.context.summary.metric, 'Deployment frequency')
      await go('calendar')
      await page.getByRole('tab', { name: 'Agenda', exact: true }).click()
      await page.getByLabel('Search calendar').fill('impossible-filter-xyz')
      const agenda = await ask()
      assert.equal(agenda.context.currentView.layout, 'Agenda')
      assert.equal(agenda.context.currentView.matchingRecords, 0)
      await go('knowledge')
      const attachment = page.locator('.cp-compose .cp-attachment')
      await expect(attachment).toContainText('Knowledge · Graph')
      const graph = page.locator('.ds-radial-canvas')
      await expect(graph).toBeVisible()
      const nodes = await graph.locator('[data-node]').count()
      const links = await graph.locator('.ds-radial-links path').count()
      assert.ok(nodes && links)
      await field.fill('What page am I on?')
      await button('Send message').click()
      await expect(log).toContainText(
        'You are on Knowledge in Graph view. The graph shows ' + nodes + ' nodes and ' + links + ' links.',
      )
      assert.deepEqual(requests.at(-1).history, [])
      if (process.env.CAPTURE)
        await page.screenshot({ path: join(process.env.CAPTURE, 'knowledge.png'), animations: 'disabled' })
      await field.pressSequentially('Reading check @ledger service')
      await page
        .getByRole('option', { name: /Ledger/ })
        .first()
        .click()
      await button('Send message').click()
      await expect(log.locator('.ar-markdown').last()).toContainText('Reading Knowledge')
      assert.equal(requests.at(-1).context.records[0].href, '#/services/ops-ledger')
      await page.keyboard.press('Control+j')
      const beforeNode = requests.length
      await graph.locator('[data-node="ops-ledger"]').click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Ask agent' }).click()
      await expect(attachment).toContainText('Ledger')
      assert.equal(requests.length, beforeNode)
      await button('Send message').click()
      await expect(log).toContainText('Verified Ledger connections')
      await button('Close chat').click()
      await graph.getByRole('button', { name: 'Payment migration', exact: true }).press('Shift+F10')
      await page.getByRole('menuitem', { name: 'Trace path from here' }).click()
      await button('Destination').click()
      await page.getByRole('option', { name: /^Ledger · service/i }).click()
      await expect(page.locator('path[data-traced]')).toHaveCount(2)
      await page.locator('.kt').getByRole('button', { name: 'Ask agent' }).click()
      await expect(field).toContainText('Explain the selected path')
      await button('Send message').click()
      await expect(log).toContainText('Trace verified Payment migration and Ledger')
      assert.deepEqual(requests.at(-1).history, [])
      await button('Close trace').press('Enter')
      await button('Focus Projects').press('Enter')
      const section = await ask()
      assert.equal(section.context.summary.selectedSection, 'Delivery / Projects')
      assert.equal(section.context.summary.sectionNodes, section.context.currentView.matchingRecords)
      assert.deepEqual(section.history, [])
      await page.getByRole('tab', { name: 'Explorer', exact: true }).click()
      await page.getByLabel('Search knowledge').fill('Review API proposal')
      await page.locator('.kg-row').filter({ hasText: 'Review API proposal' }).click()
      const explorer = await ask()
      assert.equal(explorer.context.page, 'Knowledge')
      assert.equal(explorer.context.currentView.layout, 'Explorer')
      assert.equal(explorer.context.currentRecord.title, 'Review API proposal')
      assert.equal(explorer.context.summary.selectedNode, 'Review API proposal')
      assert.deepEqual(explorer.context.currentView.filters, ['Search: Review API proposal'])
      await page.getByRole('tab', { name: 'Review', exact: true }).click()
      const review = await ask()
      assert.equal(review.context.selection, 'Knowledge · Review')
      assert.deepEqual(review.context.records, [])
      assert.equal(review.context.currentRecord, undefined)
      assert.deepEqual(review.history, [])
      await go('documents/guide')
      const editor = page.locator('.ed-detail .vx-prose[aria-label="Description"]')
      await expect(editor).toBeVisible()
      await editor
        .getByText('Section 110 explains the release procedure.', { exact: true })
        .evaluate((el) => el.scrollIntoView({ block: 'start' }))
      const doc = await ask()
      assert.equal(doc.context.currentRecord.visibleExcerpt, true)
      assert.match(doc.context.currentRecord.description, /Section 110 explains/)
      assert.doesNotMatch(doc.context.currentRecord.description, /Section 0 explains/)
      await page.keyboard.press('Control+j')
      await page.setViewportSize({ width: 390, height: 844 })
      await page.evaluate(() => {
        location.hash = '/tasks'
      })
      await page.locator('[data-record-row="review"] [data-row-title]').click()
      await expect(preview).toBeVisible()
      await page.keyboard.press('Control+j')
      await expect(field).toBeVisible()
      const mobile = await ask(true)
      assert.equal(mobile.context.currentRecord.href, '#/tasks/review')
      await button('Remove context').click()
      const detached = await ask()
      assert.equal(detached.context, undefined)
      assert.equal(detached.history, undefined)
      const hiring = await browser.newPage({ viewport: { width: 1280, height: 810 } })
      let sent = 0
      await hiring.route('**/answers', (route) => {
        sent++
        return route.abort()
      })
      hiring.setDefaultTimeout(6000)
      await hiring.goto('http://127.0.0.1:5297/?example&role=em#/hiring')
      const action = (name) => hiring.getByRole('button', { name, exact: true })
      await action('Agent').click()
      await action('Hiring status').click({ timeout: 5000 })
      await action('Send message').click()
      await expect(hiring.getByRole('log')).toContainText('Open positions')
      for (const [title, expected] of [
        ['Alex Morgan', 'Current stage'],
        ['Platform engineer', 'seats filled'],
      ]) {
        await hiring.getByRole('textbox', { name: 'Message', exact: true }).fill('Hiring status for ' + title)
        await action('Send message').click()
        await expect(hiring.getByRole('log')).toContainText(expected)
      }
      assert.equal(sent, 0)
      await hiring.close()
      assert.deepEqual(errors, [])
      console.log(
        'Brave verified the active view, filter changes, previews, reading position and graph through the Rust API with a synthetic CLI.',
      )
    } finally {
      await browser.close()
      await server.close()
    }
  })
} finally {
  process.env.PATH = previous
  await rm(bin, { recursive: true, force: true })
}
