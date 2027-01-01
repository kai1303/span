export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const themeStorageKey = 'span.theme.v1'
const preferences: readonly ThemePreference[] = ['light', 'dark', 'system']

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && preferences.includes(value as ThemePreference)
}

export function readThemePreference(storage?: Pick<Storage, 'getItem'>): ThemePreference {
  try {
    const value = (storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined))?.getItem(
      themeStorageKey,
    )
    return isThemePreference(value) ? value : 'dark'
  } catch {
    return 'dark'
  }
}

export function resolveTheme(preference: ThemePreference, prefersDark = false): ResolvedTheme {
  return preference === 'system' ? (prefersDark ? 'dark' : 'light') : preference
}

function mediaQuery() {
  if (typeof window === 'undefined') return undefined
  try {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    return typeof query.matches === 'boolean' ? query : undefined
  } catch {
    return undefined
  }
}

type MediaQueryLike = {
  addEventListener?: (type: 'change', listener: () => void) => void
  removeEventListener?: (type: 'change', listener: () => void) => void
  addListener?: (listener: () => void) => void
  removeListener?: (listener: () => void) => void
}

export function listenToMediaQuery(query: MediaQueryLike | undefined, listener: () => void) {
  if (!query) return () => {}
  try {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', listener)
      return () => {
        try {
          query.removeEventListener?.('change', listener)
        } catch {
          // A browser may revoke the media query object while the page is unloading.
        }
      }
    }
    if (typeof query.addListener === 'function') {
      query.addListener(listener)
      return () => {
        try {
          query.removeListener?.(listener)
        } catch {
          // A browser may revoke the media query object while the page is unloading.
        }
      }
    }
  } catch {
    // Missing or blocked media listeners must not prevent rendering.
  }
  return () => {}
}

let preference = readThemePreference()
const listeners = new Set<() => void>()
let query: MediaQueryList | undefined
let stopWatchingSystem = () => {}

function apply(preference: ThemePreference) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const system = preference === 'system' ? mediaQuery() : undefined
  root.dataset.theme =
    preference === 'system'
      ? system
        ? resolveTheme(preference, system.matches)
        : 'dark'
      : resolveTheme(preference)
  root.dataset.themePreference = preference
  const chrome = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (chrome) chrome.content = root.dataset.theme === 'light' ? '#f5f6f8' : '#09090a'
}

function watchSystem() {
  stopWatchingSystem()
  query = preference === 'system' ? mediaQuery() : undefined
  stopWatchingSystem = listenToMediaQuery(query, onSystemChange)
}

function onSystemChange() {
  if (preference === 'system') {
    apply(preference)
    listeners.forEach((listener) => listener())
  }
}

apply(preference)
watchSystem()

export function getThemePreference() {
  return preference
}

export function subscribeTheme(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function writeThemePreference(storage: Pick<Storage, 'setItem'> | undefined, next: ThemePreference) {
  try {
    storage?.setItem(themeStorageKey, next)
    return true
  } catch {
    return false
  }
}

function updateTheme(next: ThemePreference) {
  preference = next
  apply(next)
  watchSystem()
  listeners.forEach((listener) => listener())
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== themeStorageKey && event.key !== null) return
    const next = readThemePreference()
    if (next !== preference) updateTheme(next)
  })
}

export function setThemePreference(next: ThemePreference) {
  if (!isThemePreference(next)) return
  try {
    writeThemePreference(typeof localStorage !== 'undefined' ? localStorage : undefined, next)
  } catch {
    // Accessing localStorage itself can be blocked by the browser.
  }
  updateTheme(next)
}
