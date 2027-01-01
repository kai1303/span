import assert from 'node:assert/strict'
import test from 'node:test'
import { listenToMediaQuery, readThemePreference, resolveTheme, writeThemePreference } from '../src/theme.ts'

const storage = (value) => ({ getItem: () => value })

test('theme preference defaults to dark and accepts only the supported values', () => {
  assert.equal(readThemePreference(storage(null)), 'dark')
  assert.equal(readThemePreference(storage('light')), 'light')
  assert.equal(readThemePreference(storage('dark')), 'dark')
  assert.equal(readThemePreference(storage('system')), 'system')
  for (const value of ['', 'LIGHT', 'invalid', '{}', '{', '"light"'])
    assert.equal(readThemePreference(storage(value)), 'dark')
})

test('theme preference tolerates unavailable storage', () => {
  assert.equal(
    readThemePreference({
      getItem() {
        throw new Error('blocked')
      },
    }),
    'dark',
  )
  assert.equal(
    writeThemePreference(
      {
        setItem() {
          throw new Error('blocked')
        },
      },
      'light',
    ),
    false,
  )
})

test('system resolves from the operating system while explicit themes do not', () => {
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
})

test('media listener fallback is safe when the browser API is missing or revoked', () => {
  assert.doesNotThrow(() => listenToMediaQuery(undefined, () => {})())
  const query = {
    addEventListener() {
      throw new Error('blocked')
    },
  }
  assert.doesNotThrow(() => listenToMediaQuery(query, () => {})())
  let removed = false
  const modern = {
    addEventListener() {},
    removeEventListener() {
      removed = true
    },
  }
  const stop = listenToMediaQuery(modern, () => {})
  stop()
  assert.equal(removed, true)
})
