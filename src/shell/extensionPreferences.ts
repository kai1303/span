import { useSyncExternalStore } from 'react'
import { endpoint } from '../domains/workspace/repository'
import { extensions } from './extensions'

const storageKey = 'span.extensions.v1.' + endpoint
const listeners = new Set<() => void>()
function read(): Record<string, boolean> {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    return Object.fromEntries(
      extensions.flatMap(({ key, listing }) =>
        listing && typeof data?.[key] === 'boolean' ? [[key, data[key]]] : [],
      ),
    )
  } catch {
    return {}
  }
}
let preferences = read()
function publish() {
  for (const notify of listeners) notify()
}
function refresh(event: StorageEvent) {
  if (event.key && event.key !== storageKey) return
  preferences = read()
  publish()
}
function subscribe(notify: () => void) {
  if (!listeners.size) window.addEventListener('storage', refresh)
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
    if (!listeners.size) window.removeEventListener('storage', refresh)
  }
}

export function useExtensions() {
  const current = useSyncExternalStore(subscribe, () => preferences)
  return {
    installed(key: string) {
      return current[key] ?? extensions.find((e) => e.key === key)?.listing?.installed ?? true
    },
    setInstalled(key: string, installed: boolean) {
      preferences = { ...preferences, [key]: installed }
      publish()
      try {
        localStorage.setItem(storageKey, JSON.stringify(preferences))
        return true
      } catch {
        return false
      }
    },
  }
}
