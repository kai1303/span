import { useEffect, useMemo, useState } from 'react'
import { endpoint, example } from './repository'
import { calendarEvents, type GoogleRow } from './calendarEvents'
const url = endpoint + '/integrations/google-calendar'
type Run = {
  at: number
  calendar: string
  error?: string
  duration_ms: number
  stats?: { fetched: number; changed: number; total: number; full: boolean }
}
export type Status = {
  configured: boolean
  connected: boolean
  selected: string[]
  calendars: { id: string; summary: string; primary: boolean }[]
  history: Run[]
  blocked: boolean
  paused: boolean
  next: number
  version: number
  tag: string
  busy: boolean
  error?: string
}
async function api(path: string, init?: RequestInit) {
  if (example) throw Error('Calendar connections are only available in your personal workspace.')
  const response = await fetch(url + path, { cache: 'no-store', ...init })
  const value = await response.json().catch(() => null)
  if (!response.ok || !value) throw Error(value?.title ?? 'Unable to reach Calendar sync.')
  return { value, tag: response.headers.get('ETag') }
}
export async function status(): Promise<Status> {
  const { value, tag } = await api('')
  return { ...value, tag }
}
export async function command(
  s: Status,
  action: 'connect' | 'disconnect' | 'sync' | 'update',
  selected = s.selected,
  paused = s.paused,
) {
  const path = action === 'connect' ? '/authorizations' : action === 'sync' ? '/runs' : ''
  const { value } = await api(path, {
    method: action === 'disconnect' ? 'DELETE' : action === 'update' ? 'PUT' : 'POST',
    headers: {
      'If-Match': s.tag,
      'X-Connection-Version': String(s.version),
      'Content-Type': 'application/json',
    },
    body:
      action === 'disconnect' ? undefined : JSON.stringify(action === 'update' ? { selected, paused } : {}),
  })
  return value as { url?: string }
}
export function useCalendarEvents(today: string) {
  const [rows, set] = useState<GoogleRow[]>([])
  const [warning, warn] = useState('')
  const [loading, setLoading] = useState(!example)
  useEffect(() => {
    if (example) return
    let alive = true,
      active = false
    async function load() {
      if (active) return
      active = true
      try {
        const { value } = await api('/events')
        if (alive) {
          set(value)
          warn('')
        }
      } catch {
        if (alive) warn('Google Calendar could not refresh. Check Integrations.')
      } finally {
        if (alive) setLoading(false)
        active = false
      }
    }
    void load()
    const timer = window.setInterval(load, 60000)
    window.addEventListener('focus', load)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [])
  return { events: useMemo(() => calendarEvents(rows, today), [rows, today]), warning, loading }
}
