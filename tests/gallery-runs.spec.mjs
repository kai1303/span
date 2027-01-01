import { expect } from '@playwright/test'
import { demo } from './gallery-browser.mjs'

demo('RunTrace', 'inspect a stage and start a simulated job', async ({ b, s }) => {
  const stages = s.locator('.ds-run-lane > span')
  await expect(stages).toHaveCount(5)
  await expect(stages.nth(2)).toHaveAttribute('data-phase', 'blocked')
  const shop = s.locator('svg.li-agent-shop')
  await expect(shop).toHaveAttribute('data-illos-at', 'test')
  const bounds = await shop.boundingBox()
  expect((await b('Coding, Complete').boundingBox()).y).toBeGreaterThanOrEqual(bounds.y + bounds.height)
  await expect(shop).toHaveAttribute('data-illos-result', 'fail')
  await b('Coding, Complete').press('Enter')
  await expect(shop).toHaveAttribute('data-illos-at', 'write')
  await expect(shop.locator('.cart')).toHaveCSS('transform', /matrix/)
  await expect(s).toContainText('Coding · Complete · 4.1 s')
  await shop.locator('.st-plan').click()
  await expect(b('Intake, Complete')).toHaveAttribute('aria-pressed', 'true')
  await b('Intake, Complete').press('ArrowDown')
  await expect(b('Coding, Complete')).toBeFocused()
  await expect(s.locator('.ds-trace-track i')).toHaveCount(3)
  await b('Replay').click()
  await expect(shop).toHaveAttribute('data-illos-step', 'plan')
  await expect(shop).toHaveAttribute('data-illos-at', 'write')
  await b('Stop').click()
  await b('Preview testing').click()
  await expect(stages.nth(2).locator('i')).toBeVisible()
  await b('Testing, Working').click()
  await expect(shop).toHaveAttribute('data-illos-result', 'pending')
  await expect(s).toContainText('Testing · Working')
  await b('Stop preview').click()
  await expect(stages.nth(2).locator('i')).toHaveCount(0)
  await expect(s).toContainText('Testing · Failed')
})
demo('AgentApproval', 'allow, reset and deny a simulated request', async ({ b, s }) => {
  const gate = s.locator('svg.li-agent-gate')
  await expect(gate).toHaveAttribute('data-illos-gate', 'wait')
  await b('Allow').press('Enter')
  await expect(gate).toHaveAttribute('data-illos-gate', 'open')
  await expect(s.locator('#approval-example [role=status]')).toHaveText('Allowed')
  await b('Reset gate').click()
  await b('Deny').click()
  await expect(gate).toHaveAttribute('data-illos-gate', 'shut')
  await expect(s.locator('#approval-example [role=status]')).toHaveText('Denied')
})
demo('SourceDeck', 'change the active source with the keyboard', async ({ b, s }) => {
  await b(/Delivery notes/).press('Enter')
  await expect(s).toContainText('Deployments require a passing build.')
  await expect(b(/Delivery notes/)).toHaveAttribute('aria-pressed', 'true')
  await expect(s).not.toContainText('Retries stop after the third attempt.')
})

demo('AgentTeam', 'answer Intake and stop and restart Coding', async ({ b, s }) => {
  const team = s.locator('#team-example')
  await expect(team.getByRole('meter')).toHaveCount(4)
  await expect(team).toContainText('One agent needs you')
  await b('Explorer').press('Enter')
  await expect(team).toContainText('You chose Explorer')
  await expect(team).toContainText('3 agents at work')
  await b('Stop Coding').click()
  await expect(team).toContainText('1 stopped')
  await b('Restart Coding').click()
  await b('Change answer').click()
  await b('All views').click()
  await expect(team).toContainText('You chose All views')
  await expect(team).toContainText('3 agents at work')
})

demo(
  'AgentTeamComposer',
  'switch conversations and recover a failed upload',
  async ({ b, input, s, page }) => {
    await page.clock.install()
    await b('Open team chat').click()
    const team = s.locator('.cp-team')
    const toggle = b('4 agents')
    const lane = team.locator('li').filter({ hasText: 'Retry interrupted uploads' })
    const statusColor = (state) =>
      toggle.locator('span[data-status=' + state + ']').evaluate((el) => getComputedStyle(el).color)
    await expect(team.getByText('Running', { exact: true })).toHaveCSS('color', await statusColor('working'))
    await expect(team.getByText('Done', { exact: true })).toHaveCSS('color', await statusColor('done'))
    const light = process.env.SPAN_TEST_THEME === 'light'
    await page.mouse.move(0, 0)
    await expect(team.locator('.team-extension')).toHaveCSS(
      'background-color',
      light ? 'rgb(248, 249, 251)' : 'rgb(34, 34, 34)',
    )
    await expect(s.locator('.cp-editor')).toHaveCSS(
      'background-color',
      light ? 'rgb(238, 240, 244)' : 'rgb(40, 40, 40)',
    )
    await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(toggle).toHaveCSS('box-shadow', /inset/)
    await expect(team.locator('li[data-state=waiting]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await toggle.hover()
    await expect(toggle).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(toggle).toContainText('1 error')
    await expect(lane).toHaveAttribute('data-state', 'error')
    await expect(lane).toContainText('The upload timed out at 60%.')
    const bands = toggle.locator('.mini i:not([data-empty])')
    const shares = () =>
      bands.evaluateAll((items) =>
        items.map((el) => [
          el.dataset.status,
          el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width,
        ]),
      )
    await expect.poll(shares).toEqual([
      ['error', 0.25],
      ['waiting', 0.25],
      ['working', 0.25],
      ['done', 0.25],
    ])
    const bandStyle = (state, prop) =>
      toggle
        .locator('.mini i[data-status=' + state + ']')
        .evaluate((el, key) => getComputedStyle(el, '::before')[key], prop)
    for (const state of ['error', 'waiting']) {
      const zone = toggle.locator('.mini i[data-status=' + state + ']')
      await expect(zone).toHaveCSS('color', await statusColor(state))
      await expect(zone).toHaveCSS('animation-name', 'none')
      expect(parseFloat(await bandStyle(state, 'width'))).toBeCloseTo((await zone.boundingBox()).width * 0.75)
    }
    const positions = () =>
      bands.evaluateAll((items) => items.map((el) => getComputedStyle(el, '::before').backgroundPositionX))
    const start = await positions()
    await expect.poll(async () => (await positions()).every((x, i) => x !== start[i])).toBe(true)
    const intake = team.locator('li').filter({ hasText: 'Set the upload limit' })
    const activity = (row) =>
      row.locator('canvas').evaluate((canvas) => {
        const { width } = canvas
        const { data } = canvas.getContext('2d').getImageData(0, 1, width, 1)
        const left = []
        let zone = width
        for (let x = 0; x < width; x++) {
          const i = x * 4
          if (!data[i + 3]) continue
          if (data[i] > data[i + 1]) zone = Math.min(zone, x)
          else if (x < width * 0.7) left.push(data[i + 3])
        }
        return { left, zoneShare: 1 - zone / width }
      })
    for (const row of [intake, lane]) {
      const initial = await activity(row)
      expect(initial.left.length).toBeGreaterThan(0)
      expect(initial.zoneShare).toBeCloseTo(0.25, 1)
      await expect.poll(async () => (await activity(row)).left).not.toEqual(initial.left)
    }
    const coding = team.getByRole('meter', { name: /Coding/ })
    const fullWidth = () =>
      team.locator('canvas').evaluateAll((tracks) =>
        tracks.map((canvas) => {
          const { data } = canvas.getContext('2d').getImageData(canvas.width - 12, 1, 12, 1)
          return data.some((value, i) => i % 4 === 3 && value > 0)
        }),
      )
    await expect.poll(fullWidth).toEqual([true, true, true, true])
    const runningDots = () => coding.locator('canvas').evaluate((canvas) => canvas.toDataURL())
    const first = await runningDots()
    await expect.poll(runningDots).not.toBe(first)
    await expect(coding).toHaveAttribute('aria-valuenow', '2')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(positions).toEqual(Array(4).fill('50%'))
    expect((await activity(lane)).zoneShare).toBeCloseTo(0.25, 1)
    await expect.poll(fullWidth).toEqual([true, true, true, true])
    const still = await activity(intake)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    expect(await activity(intake)).toEqual(still)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect.poll(async () => (await activity(intake)).left).not.toEqual(still.left)
    await b(/Open chat · Testing/).press('Enter')
    await input('Message').fill('Check the last saved chunk')
    await b(/Open chat · Delivery/).click()
    await expect(input('Message')).toBeEmpty()
    await b(/Open chat · Testing.*Draft/).click()
    await expect(input('Message')).toHaveText('Check the last saved chunk')
    const sweep = async (row, state, act) => {
      await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 500))
      await act()
      await expect(row).toHaveAttribute('data-state', state)
      expect((await activity(row)).zoneShare).toBeCloseTo(state === 'working' ? 0.25 : 0, 1)
      await page.clock.runFor(230)
      const halfway = (await activity(row)).zoneShare
      expect(halfway).toBeGreaterThan(0.03)
      expect(halfway).toBeLessThan(0.22)
      await page.clock.runFor(300)
      expect((await activity(row)).zoneShare).toBeCloseTo(state === 'working' ? 0 : 0.25, 1)
      await page.clock.resume()
    }
    const retry = () => b('Retry', lane).press('Enter')
    await sweep(lane, 'working', retry)
    await sweep(lane, 'error', () => b('Simulate timeout', lane).press('Enter'))
    await sweep(lane, 'working', retry)
    await expect(toggle).not.toContainText('error')
    await expect.poll(shares).toEqual([
      ['waiting', 0.25],
      ['working', 0.5],
      ['done', 0.25],
    ])
    const bar = lane.locator('canvas')
    await expect(bar).toHaveCSS('height', '17px')
    await b('Finish', lane).click()
    await expect(lane).toHaveAttribute('data-state', 'done')
    await expect(lane.getByText('Done', { exact: true })).toHaveCSS('color', await statusColor('done'))
    await expect(bar).toHaveCSS('height', '17px')
    await expect(toggle).toContainText('2 done')
    const finished = [
      ['waiting', 0.25],
      ['working', 0.25],
      ['done', 0.5],
    ]
    await expect.poll(shares).toEqual(finished)
    await expect(lane).toHaveCSS('box-shadow', 'none')
    await page.setViewportSize({ width: 375, height: 670 })
    await expect(b('Team chat')).toBeInViewport()
    await expect.poll(async () => (await activity(intake)).zoneShare).toBeCloseTo(0.25, 1)
    await b('Team chat').click()
    await expect(s.getByRole('dialog')).toHaveAccessibleName(/Team chat/)
    await toggle.click()
    await expect(team.getByRole('meter')).toHaveCount(0)
    await page.mouse.move(0, 0)
    await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(toggle).not.toHaveCSS('box-shadow', /inset/)
    await expect(toggle).toBeInViewport()
    await expect.poll(shares).toEqual(finished)
    await expect.poll(() => bandStyle('working', 'animationName')).toBe('team-mini-flow')
    await expect(input('Message')).toBeInViewport()
    await toggle.click()
    await b(/Open chat · Intake/).click()
    await input('Message').fill('25 MB')
    await sweep(intake, 'working', () => input('Message').press('Enter'))
    await sweep(intake, 'waiting', () => b('Request input', intake).press('Enter'))
    await sweep(intake, 'working', () => b('25 MB', intake).press('Enter'))
    await expect(toggle).toContainText('2 running')
    await toggle.click()
    await expect.poll(shares).toEqual([
      ['working', 0.5],
      ['done', 0.5],
    ])
  },
)
