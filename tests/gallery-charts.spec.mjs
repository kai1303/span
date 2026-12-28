import { expect } from '@playwright/test'
import { demo } from './gallery-browser.mjs'

for (const [name, label, item] of [
  ['StackedBar3D', 'Weekly delivery', 'Features 90'],
  ['Donut3D', 'Delivery health', 'On track 18'],
  ['Area3D', 'Weekly releases', 'Mobile 12'],
  ['Treemap3D', 'Budget allocation', 'Cloud 36k'],
  ['Network3D', 'Launch dependencies', 'Checkout'],
]) {
  demo(name, 'inspect ' + item + ', return to overview and switch to 2D', async ({ role, b, tab }) => {
    const chart = role('group', label + ' chart')
    await b(item, chart).click()
    await expect(b('Back to overview', chart)).toBeVisible()
    await b('Back to overview', chart).click()
    await expect(b('Reset camera', chart)).toBeVisible()
    await tab('2D', chart).click()
    await expect(tab('2D', chart)).toHaveAttribute('aria-selected', 'true')
    await tab('3D', chart).click()
    await expect(b(item, chart)).toBeVisible()
  })
}
demo('IsometricHeatmap', 'change the palette and inspect a day', async ({ b, option, role }) => {
  await b('Palette, lavender').click()
  await option(/emerald/i).click()
  await expect(b(/Palette, emerald/i)).toBeVisible()
  const day = role('group', 'Daily activity')
    .getByRole('button', { name: /2 reviews$/ })
    .first()
  await day.press('Enter')
  await expect(day).toHaveAttribute('aria-pressed', 'true')
})
demo('Metrics', 'select a metric and switch the reporting period', async ({ b, tab, s }) => {
  await b('Issues completed').click()
  await expect(b('Issues completed')).toHaveAttribute('aria-pressed', 'true')
  await tab('30 days').click()
  await expect(s).toContainText('in prior 30 days')
})
demo('GroupedBars', 'select the first quarter and compare planned vs actual', async ({ role, tab, s }) => {
  await tab('Q1', role('tablist', 'Planned and actual quarter')).click()
  await expect(s).toContainText('Q1 · 90 of 120')
})
demo('BubbleChart', 'change the quarter and inspect a bubble', async ({ role, tab, s }) => {
  await tab('Q1', role('tablist', 'Impact and effort quarter')).click()
  const plot = role('group', 'Impact and effort')
  await plot.locator('.recharts-scatter-symbol').first().hover()
  await expect(plot).toContainText('Benefit')
  await expect(plot).toContainText('Cost')
})
demo('TrendChart', 'change quarters and inspect the latest measurement', async ({ role, tab, b }) => {
  await tab('Q1', role('tablist', /Success rate/)).click()
  await expect(b(/Success rate, 97%, Latest/)).toBeVisible()
  await expect(role('group', 'Success rate chart')).toContainText('Target 99%')
})
demo('MetricTile', 'measure focus time after changing the day plan', async ({ tab, role }) => {
  await tab('Busy').click()
  await expect(role('region', 'Planned focus time')).toContainText('2h')
})
demo('CapacityBar', 'overbook and restore the day', async ({ tab, role, s }) => {
  await tab('Busy').click()
  await expect(s).toContainText('45m over capacity')
  await expect(role('meter', 'Capacity used')).toHaveAttribute('aria-valuenow', '100')
  await tab('Balanced').click()
  await expect(s).toContainText('1h 15m remaining')
})
demo('UpcomingMeeting', 'expand prep notes and advance past the last meeting', async ({ tab, text, s }) => {
  await text('Prepare').click()
  await expect(s).toContainText('Check in on mentoring')
  await tab('16:00').click()
  await expect(s).toContainText('No upcoming meetings')
})
demo('DailyTimeline', 'open an engineering sync from the time track', async ({ b, d }) => {
  await b('09:30 – 10:00 · Engineering sync').click()
  await expect(d).toContainText('Engineering sync')
})
demo('DonutChart', 'focus a time slice and verify the percentage', async ({ b, s }) => {
  await b(/^Meetings, 2.25h/).focus()
  await expect(s.locator('#allocation-preview')).toContainText('28%')
})
demo('SankeyChart', 'isolate a flow and restore all paths', async ({ b }) => {
  const path = b('Bug → Web, 2')
  await path.press('Enter')
  await expect(path).toHaveAttribute('aria-pressed', 'true')
  await path.press('Enter')
  await expect(path).toHaveAttribute('aria-pressed', 'false')
})
demo('StackedBarChart', 'show weighted shares and restore a workload series', async ({ b, tab, s }) => {
  await tab('Share').click()
  await expect(b('Focus')).toContainText('44.4%')
  const series = b('Reviews')
  await series.click()
  await expect(series).toHaveAttribute('aria-pressed', 'false')
  const monday = s.locator('#workload-preview .recharts-bar-rectangle path').first()
  await monday.hover()
  await expect(b('Focus')).toContainText('46.2%')
  await series.click()
  await expect(series).toHaveAttribute('aria-pressed', 'true')
  await tab('Hours').click()
  await monday.hover()
  await expect(series).toContainText('1.5h')
})
demo('VerticalBarChart', 'compare working bar counts across date ranges', async ({ s, tab }) => {
  const bars = s.locator('#focus-preview .recharts-bar-rectangle')
  await expect(bars).toHaveCount(30)
  await tab('7 days').click()
  await expect(bars).toHaveCount(7)
})
demo('CalendarHeatmap', 'move one week by keyboard', async ({ role }) => {
  const days = role('group', 'Review activity').getByRole('button')
  await days.first().press('ArrowRight')
  await expect(days.nth(7)).toBeFocused()
  await expect(days.nth(7)).toHaveAttribute('aria-pressed', 'true')
})
demo('ProjectProgress', 'compare issue counts between snapshots', async ({ tab, role }) => {
  await tab('Previous').click()
  await expect(role('progressbar', 'Search migration')).toHaveAttribute('aria-valuenow', '70')
  await tab('Current').click()
  await expect(role('progressbar', 'Search migration')).toHaveAttribute('aria-valuenow', '85')
})
demo('AgendaRow', 'inspect the release review from the agenda', async ({ b, d }) => {
  await b(/^14:00 Release review/).press('Enter')
  await expect(d).toContainText('Release review')
})
demo('AttentionList', 'complete a review and check the count', async ({ role, s }) => {
  await role('checkbox', /Review the migration/).click()
  await expect(s.locator('#attention-preview')).toContainText('2 open')
})
demo('RadarChart', 'isolate one outline and restore the other two', async ({ b }) => {
  await b('Manager').click()
  await b('Staff').click()
  await expect(b('Self')).toBeDisabled()
  await expect(b('Staff')).toHaveAttribute('aria-pressed', 'false')
  await b('Staff').click()
  await b('Manager').click()
  await expect(b('Self')).toBeEnabled()
  await expect(b('Manager')).toHaveAttribute('aria-pressed', 'true')
})
demo('LevelWheel', 'inspect a score, pin a segment and clear the selection', async ({ role, key, s }) => {
  const chart = role('img', 'Sample skill wheel')
  const reading = s.locator('.ds-level-wheel [role=status]')
  await chart.focus()
  await key('ArrowRight')
  await expect(reading).toContainText('Design, Manager level 3, Self rating 4')
  await key('Enter')
  await expect(reading).toContainText('Pinned, Design')
  await chart.getByText('Delivery', { exact: true }).hover()
  await expect(reading).toContainText('Delivery, Manager level 3, Self rating 3')
  await s.locator('#level-wheel-preview').hover()
  await expect(reading).toContainText('Pinned, Design')
  await key('Escape')
  await expect(reading).toHaveText('3/10 at target')
})
demo('RadarPair', 'synchronize highlighted axes between both plots', async ({ role, key, s }) => {
  const pair = role('group', 'Sample paired ratings')
  const reading = s.locator('.ds-radar-pair [role=status]')
  await pair.focus()
  await key('ArrowRight')
  await expect(reading).toContainText('Impact')
  await role('img', 'Manager', pair)
    .getByText(/Design/)
    .hover()
  await expect(pair.locator('[data-active=true] text')).toHaveText([/Design\s*4/, /Design\s*3/])
  await expect(reading).toContainText('Design')
})
