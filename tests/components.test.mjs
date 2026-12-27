import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarDays, moveDay, moveMonth, comparison } from '../src/design-system/dates.ts'
test('month grids have six complete weeks with the chosen start day', () => {
  const days = calendarDays('2026-02-10')
  assert.equal(days.length, 42)
  assert.equal(days[0], '2026-01-26')
  assert.equal(calendarDays('2026-02-10', 0)[0], '2026-02-01')
  assert.equal(days[41], '2026-03-08')
})
test('month and day navigation handle leap years and year boundaries', () => {
  assert.equal(moveMonth('2024-01-31', 1), '2024-02-29')
  assert.equal(moveMonth('2025-01-31', -1), '2024-12-31')
  assert.equal(moveDay('2025-01-01', -1), '2024-12-31')
})
test('relative changes handle a zero baseline', () => {
  assert.equal(comparison(8, 4), 100)
  assert.equal(comparison(3, 4), -25)
  assert.equal(comparison(10, 0), null)
  assert.equal(comparison(0, 0), 0)
})
