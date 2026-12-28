import { expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'

export async function screenCv({ page, dialog, tab, click, save, shot }) {
  const requests = []
  await page.route('**/answers', async (route) => {
    requests.push(route.request().postDataJSON())
    const reply = JSON.stringify([
      {
        index: 1,
        excerpt: requests.length === 1 ? 'Made up experience.' : 'Built SQL reports.',
        question: 'How did you validate the reports?',
      },
      { index: 2, excerpt: '', question: 'What have you built with Python?' },
    ])
    await route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson',
      body: JSON.stringify({ text: reply }) + '\n{"done":true}\n',
    })
  })
  async function openScreen() {
    await click('Lou Example')
    const toggle = dialog.getByRole('button', { name: /^CV screening/ })
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  }
  await openScreen()
  const input = dialog.getByLabel('Choose CV file')
  const cv = dialog.getByRole('textbox', { name: 'CV text', exact: true })
  await input.setInputFiles({
    name: 'sample.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Simple example'),
  })
  await expect(cv).toHaveValue('Simple example')
  const toggle = dialog.getByRole('button', { name: /^CV screening/ })
  await toggle.click()
  await expect(cv).toHaveCount(0)
  await toggle.click()
  await expect(cv).toHaveValue('Simple example')
  const word = zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Python</w:t></w:r><w:r><w:t> service</w:t></w:r></w:p></w:body></w:document>',
    ),
  })
  await input.setInputFiles({
    name: 'test.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(word),
  })
  await expect(cv).toHaveValue('Python service')
  const blank = await page.context().browser().newPage()
  const pdf = () => blank.pdf({ format: 'A4' })
  await input.setInputFiles({ name: 'empty.pdf', mimeType: 'application/pdf', buffer: await pdf() })
  await expect(dialog.locator('.hi-cv').getByRole('alert')).toContainText('No selectable text')
  await blank.setContent('<h1>Example</h1><p>Built SQL reports.</p><p>Omit-this-private-marker</p>')
  await input.setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: await pdf() })
  await blank.close()
  await expect(cv).toHaveValue(/Built SQL reports\./)
  await click('Check CV locally')
  await click('SQL Required')
  await expect(dialog.locator('blockquote')).toHaveText('Built SQL reports.')
  await expect(dialog).toContainText('Missing evidence')
  await click('SQL review, Pending')
  await page.getByRole('menuitem', { name: 'Yes', exact: true }).click()
  await click('Python Required')
  await expect(dialog).toContainText('What experience, if any, do you have with Python?')
  await click('Python review, Pending')
  await page.getByRole('menuitem', { name: 'No', exact: true }).click()
  await dialog.getByLabel('Reviewer note for Python').fill('Ask about ETL.')
  await click('Python Required')
  await shot('cv-local')
  assert.equal(requests.length, 0)
  await save()
  const api = await page.request.get('http://127.0.0.1:5188/api/v1/workspaces/example')
  const { data } = await api.json()
  const person = data.items.find((r) => r.title === 'Lou Example')
  assert.equal(person.candidate.screening.method, 'local')
  assert.equal(person.candidate.screening.findings[1].reviewer.note, 'Ask about ETL.')
  assert(!JSON.stringify(data).includes('Omit-this-private-marker'))
  await openScreen()
  await click('SQL Required')
  await expect(dialog.locator('blockquote')).toHaveText('Built SQL reports.')
  await click('Review again')
  await expect(cv).toHaveValue('')
  await cv.fill('Built SQL reports.')
  await tab('AI review', dialog)
  await shot('cv-confirm')
  assert.equal(requests.length, 0)
  await click('Send to Codex')
  await expect(dialog.locator('.hi-cv').getByRole('alert')).toContainText('No findings were applied')
  assert.deepEqual(requests[0].context, {
    cv: 'Built SQL reports.',
    requirements: ['SQL', 'Python'],
    description: '',
  })
  assert.equal(requests[0].toolFiles, undefined)
  await click('Send to Codex')
  await expect(dialog.getByRole('heading', { name: 'AI summary' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'SQL review, Yes' })).toBeVisible()
  await click('SQL Required')
  await expect(dialog).toContainText('How did you validate the reports?')
  await expect(dialog.locator('blockquote')).toHaveText('Built SQL reports.')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('cv-mobile')
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.setViewportSize({ width: 1366, height: 900 })
  await save()
  await tab('Open positions')
  await page
    .getByRole('row')
    .filter({ hasText: 'Senior data engineer' })
    .getByRole('button', { name: /CV rules/ })
    .click()
  await click('SQL · Required')
  await tab('Auto AI')
  await page.getByLabel('Evidence to look for').fill('Reports with SQL')
  await save('Save rules')
  await tab('Candidates')
  await page.getByLabel('Search candidates').fill('Lou Example')
  await openScreen()
  await click('Review again')
  await input.setInputFiles({
    name: 'fresh.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Built SQL reports.'),
  })
  await click('SQL Required')
  await expect(dialog.locator('blockquote')).toHaveText('Built SQL reports.')
  assert.equal(requests.length, 3)
  assert.equal(requests[2].context.rules[0].detail, 'Reports with SQL')
  assert(!JSON.stringify(requests[2]).includes('Ask about ETL.'))
  await click('SQL review, Pending')
  await page.getByRole('menuitem', { name: 'Yes', exact: true }).click()
  await dialog.getByLabel('Reviewer note for SQL').fill('Verified the reports.')
  await save('Advance to interview')
  await expect(page.getByRole('row').filter({ hasText: 'Lou Example' })).toContainText('Screening')
  await openScreen()
  await click('SQL Required')
  await expect(dialog.getByLabel('Reviewer note for SQL')).toHaveValue('Verified the reports.')
  await expect(dialog.getByRole('button', { name: 'Advance to interview' })).toHaveCount(0)
  await click('Cancel')
  await page.unroute('**/answers')
}
