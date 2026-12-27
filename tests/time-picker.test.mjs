import test from 'node:test'
import assert from 'node:assert/strict'
import { hours, minuteChoices, parseTime, twoDigits, wheelIndex } from '../src/design-system/timeValues.ts'

test('time entry normalizes keyboard and numeric keypad input', () => {
  for (const [text, value] of [
    ['930', '09:30'],
    ['9:07', '09:07'],
    ['0000', '00:00'],
    ['2359', '23:59'],
    [' 00:01 ', '00:01'],
  ]) {
    assert.equal(parseTime(text), value)
  }
  for (const text of ['', '13:', '2:4', '12:60', '24:00', '9999', '00:00:00', '-1:05', '9:00pm']) {
    assert.equal(parseTime(text), null)
  }
})

test('every exact minute is selectable and round-trips without rounding', () => {
  assert.deepEqual(
    hours,
    Array.from({ length: 24 }, (_, i) => i),
  )
  const steps = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]
  for (let minute = 0; minute < 60; minute++) {
    const options = minuteChoices(minute)
    assert.deepEqual(
      options,
      [...new Set([...steps, minute])].sort((a, b) => a - b),
    )
    for (const hour of hours) {
      const text = twoDigits(hour) + ':' + twoDigits(minute)
      assert.equal(parseTime(text), text)
      assert.equal(parseTime(text.replace(':', '')), text)
    }
  }
})

test('keyboard steps clamp at column boundaries and leave other keys untouched', () => {
  assert.equal(wheelIndex('ArrowUp', 0, 24), 0)
  assert.equal(wheelIndex('ArrowDown', 23, 24), 23)
  assert.equal(wheelIndex('Home', 8, 12), 0)
  assert.equal(wheelIndex('End', 0, 13), 12)
  assert.equal(wheelIndex('PageDown', 2, 12), 7)
  assert.equal(wheelIndex('PageUp', 3, 12), 0)
  for (const key of ['Escape', 'Enter', 'ArrowRight', 'Tab', '2']) assert.equal(wheelIndex(key, 2, 12), null)
})
