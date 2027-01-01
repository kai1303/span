import { useCallback, useEffect, useRef, useState } from 'react'
import { endpoint, example } from './repository'
import type { Selection, Sample } from './github'

type Snapshot = {
  selection: Selection | null
  synced: number
  paused: boolean
  error: string | null
}
export type Status = Snapshot & {
  version: number
  tag: string
  connected: boolean
  account: string
  accountId: string
  busy: boolean
  activity: 'sync' | 'discover' | null
  next: number
  discovery: { viewer: { login: string; id: string }; repos: string[] } | null
  samples: { repo: string; open: number; merged: number; waiting: number }[]
}
type Feed = Snapshot & { samples: Sample[] }
export const syncDate = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

async function api(path: string, init?: RequestInit) {
  if (example) throw Error('GitHub is only available in your personal workspace.')
  const response = await fetch(endpoint + '/integrations/github' + path, { cache: 'no-store', ...init })
  const value = await response.json().catch(() => null)
  if (!response.ok || !value) throw Error(value?.title ?? 'Could not reach GitHub sync.')
  return { ...value, tag: response.headers.get('ETag') }
}
export async function command(s: Status, action: 'verify' | 'sync' | 'pause' | 'disconnect' | Selection) {
  const save = typeof action === 'object'
  const path = action === 'verify' ? '/authorizations' : action === 'sync' ? '/runs' : ''
  const body = save
    ? { account: s.discovery?.viewer.id ?? s.accountId, selection: action }
    : action === 'pause'
      ? { paused: !s.paused }
      : {}
  await api(path, {
    method: save ? 'PUT' : action === 'pause' ? 'PATCH' : action === 'disconnect' ? 'DELETE' : 'POST',
    headers: {
      'If-Match': s.tag,
      'X-Connection-Version': String(s.version),
      'Content-Type': 'application/json',
    },
    body: action === 'disconnect' ? undefined : JSON.stringify(body),
  })
}

export function useGitHubResource<P extends '' | '/pull-requests'>(path: P, enabled = true) {
  const [data, set] = useState<P extends '' ? Status : Feed>()
  const [offline, warn] = useState(false)
  const serial = useRef(0)
  const load = useCallback(async () => {
    if (example || !enabled) return
    const id = ++serial.current
    try {
      const value = await api(path)
      if (id === serial.current) {
        set(value)
        warn(false)
      }
    } catch {
      if (id === serial.current) warn(true)
    }
  }, [path, enabled])
  const delay = path ? 60000 : data && 'busy' in data && data.busy ? 1100 : 15000
  useEffect(() => {
    if (example || !enabled) {
      set(undefined)
      return
    }
    void load()
    window.addEventListener('focus', load)
    return () => {
      serial.current++
      window.removeEventListener('focus', load)
    }
  }, [load, enabled])
  useEffect(() => {
    if (example || !enabled) return
    const timer = window.setInterval(load, delay)
    return () => window.clearInterval(timer)
  }, [delay, load, enabled])
  return { data, offline, load }
}
