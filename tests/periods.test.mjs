import test from 'node:test'
import assert from 'node:assert/strict'
import { typedDate, inRange, periodDate } from '../src/design-system/periods.ts'

test('partial dates resolve to the requested local calendar boundary', () => {
  const today = '2026-12-31'
  for (const [input, start, end] of [
    ['Feb 2028', '2028-02-01', '2028-02-29'],
    ['May 2027', '2027-05-01', '2027-05-31'],
    ['Q4', '2026-10-01', '2026-12-31'],
    ['h1 2027', '2027-01-01', '2027-06-30'],
    ['2027', '2027-01-01', '2027-12-31'],
  ]) {
    assert.equal(typedDate(input, today, 'start'), start)
    assert.equal(typedDate(input, today, 'end'), end)
    assert.equal(typedDate(input, today), '')
  }
  assert.equal(periodDate(2027, 'Half-year', 1, 'start'), '2027-07-01')
  assert.equal(typedDate('tomorrow', today), '2027-01-01')
  assert.equal(typedDate('2/29/2028', today), '2028-02-29')
  assert.equal(typedDate('2028-03-12', today), '2028-03-12')
})
test('invalid and out-of-range dates cannot roll into another month', () => {
  for (const input of ['2/29/2027', '2027-02-31', 'Q5', 'H3', 'Abc', '13/01/2027', '0000', 'May 27'])
    assert.equal(typedDate(input, '2027-01-01', 'end'), '')
  assert.equal(inRange('2027-05-31', '2027-06-01'), false)
  assert.equal(inRange('2027-05-31', '', '2027-05-01'), false)
  assert.equal(inRange('2027-05-31', '2027-05-31', '2027-05-31'), true)
})
