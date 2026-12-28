import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { draftItem } from '../src/workspace.ts'

// Observe the actual Web Audio output without replacing the audio engine.
export async function observeChimes(context) {
  const peaks = []
  await context.exposeFunction('recordChime', (peak) => peaks.push(peak))
  await context.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (target, ...args) {
      if (target === this.context.destination) {
        const analyser = this.context.createAnalyser()
        analyser.fftSize = 16384
        connect.call(this, analyser)
        setTimeout(() => {
          const data = new Float32Array(analyser.fftSize)
          analyser.getFloatTimeDomainData(data)
          window.recordChime(Math.max(...data))
        }, 120)
      }
      return connect.call(this, target, ...args)
    }
  })
  return peaks
}

export async function checkSound(page, peaks) {
  assert.deepEqual(peaks, [], 'Opening, reading, snoozing and restoring alerts should be silent')
  const sound = page.getByRole('switch', { name: 'Notification sound' })
  const settings = page.getByRole('button', { name: 'Display options' })
  await settings.click()
  await expect(sound).toBeChecked()
  await sound.click()
  await page.reload()
  await settings.click()
  await expect(sound).not.toBeChecked()
  await page.keyboard.press('Escape')

  const endpoint = '/api/v1/workspaces/example'
  const deliver = async (id) => {
    const root = new URL(endpoint, page.url()).href
    const response = await page.request.get(root)
    const task = { ...draftItem('issue'), id, title: 'Sound test ' + id, target: '2025-01-01' }
    const created = await page.request.post(root + '/tasks', {
      headers: { 'If-Match': response.headers().etag },
      data: task,
    })
    assert.equal(created.status(), 201)
    await page.evaluate((key) => {
      const channel = new BroadcastChannel(key + '/task-updates')
      channel.postMessage(null)
      channel.close()
    }, endpoint)
  }
  await deliver('silent')
  await expect(page).toHaveTitle('(1) Inbox · Span')
  const other = await page.context().newPage()
  try {
    await other.goto(new URL('#/home', page.url()).href)
    await expect(other).toHaveTitle('(1) Home · Span')
    const bell = other.getByRole('button', { name: /^Notifications,/ })
    await bell.click()
    const quick = other.getByRole('button', { name: 'Notification sound', exact: true })
    await expect(quick).toHaveAttribute('aria-pressed', 'false')
    assert.deepEqual(peaks, [], 'Muted notifications must stay quiet')
    await quick.click()
    await expect.poll(() => peaks.length).toBe(1)
    await settings.click()
    await expect(sound).toBeChecked()
    await deliver('audible')
    await expect(page).toHaveTitle('(2) Inbox · Span')
    await expect(other).toHaveTitle('(2) Home · Span')
    await expect.poll(() => peaks.length).toBe(2)
    await page.waitForTimeout(450)
    assert.equal(peaks.length, 2, 'One preview and one chime across both tabs')
    assert.ok(peaks.every((peak) => peak > 0.01 && peak < 0.2), 'Expected a quiet, non-silent signal')
    console.log('Brave notification audio peaks', peaks)
  } finally {
    await other.close()
  }
}
