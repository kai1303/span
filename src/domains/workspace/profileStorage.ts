import { displayName } from './profile.ts'

// The workspace endpoint already distinguishes both roles and their examples.
const key = (endpoint: string) => 'span.profile.name.v1:' + endpoint

export function readProfileName(endpoint: string, storage?: Pick<Storage, 'getItem'>) {
  try {
    const saved = (storage ?? localStorage).getItem(key(endpoint))
    return saved === null ? '' : displayName(JSON.parse(saved))
  } catch {
    return ''
  }
}

export function writeProfileName(
  endpoint: string,
  value: string | null,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
) {
  try {
    const store = storage ?? localStorage
    if (value === null) store.removeItem(key(endpoint))
    else {
      const name = displayName(value)
      if (!name) return false
      store.setItem(key(endpoint), JSON.stringify(name))
    }
    return true
  } catch {
    return false
  }
}
