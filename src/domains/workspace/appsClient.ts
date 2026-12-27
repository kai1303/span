import { useCallback, useEffect, useRef, useState } from 'react'
import { endpoint, example } from './repository'
import type { AppId, Setup, Results, Status, Feed } from './appConnections'
export type Action = Setup | 'sync' | 'pause' | 'disconnect'
const root = endpoint + '/integrations/apps'
async function request(path: string, init?: RequestInit) {
  if (example) throw Error('Open your personal workspace to connect apps.')
  const response = await fetch(root + path, { cache: 'no-store', ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw Error(data?.title ?? 'Could not reach the Span API.')
  return { data, tag: response.headers.get('ETag') ?? '' }
}
export function useApps<T extends Status | Feed>(path = '') {
  type Snapshot = { data: Results<T>; tag: string; path: string }
  const [snapshot, set] = useState<Snapshot>()
  const [offline, warn] = useState(false)
  const seq = useRef(0)
  const load = useCallback(async () => {
    if (example) return
    const id = ++seq.current
    try {
      const result = await request(path)
      if (id === seq.current) {
        set({ ...result, path })
        warn(false)
      }
    } catch {
      if (id === seq.current) warn(true)
    }
  }, [path])
  const data = snapshot?.path === path ? snapshot.data : undefined
  const delay = path ? 60000 : Object.values(data ?? {}).some((s) => (s as Status)?.busy) ? 1200 : 15000
  useEffect(() => {
    if (example) return
    void load()
    window.addEventListener('focus', load)
    return () => {
      seq.current++
      window.removeEventListener('focus', load)
    }
  }, [load])
  useEffect(() => {
    if (example) return
    const interval = window.setInterval(load, delay)
    return () => window.clearInterval(interval)
  }, [load, delay])
  return { data, tag: snapshot?.tag ?? '', load, offline }
}
export async function send(id: AppId, action: Action, status: Status, tag: string) {
  const { data } = await request('/' + id + (action === 'sync' ? '/runs' : ''), {
    method:
      typeof action === 'object'
        ? 'PUT'
        : action === 'disconnect'
          ? 'DELETE'
          : action === 'pause'
            ? 'PATCH'
            : 'POST',
    headers: {
      'Content-Type': 'application/json',
      'If-Match': tag,
      'X-Connection-Version': String(status.version),
    },
    body:
      action === 'disconnect'
        ? undefined
        : JSON.stringify(action === 'pause' ? { paused: !status.paused } : action === 'sync' ? {} : action),
  })
  return typeof data.url === 'string' && data.url.startsWith('https://accounts.google.com/') ? data.url : ''
}
