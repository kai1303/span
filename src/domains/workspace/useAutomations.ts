import { useEffect, useState, useCallback, useRef } from 'react'
import type { Config, Listing } from './automation'
import { endpoint } from './repository'

const base = endpoint + '/ai-sync/automations'
async function request(path = '', options?: RequestInit) {
  const response = await fetch(base + path, { cache: 'no-store', ...options })
  if (!response.headers.get('content-type')?.includes('json'))
    throw Error('Check the local Span API and refresh.')
  const data = await response.json()
  if (!response.ok) throw Error(data.title || 'Could not update automations.')
  return { data: data as Listing, tag: response.headers.get('etag') || '' }
}
export function useAutomations(editing: boolean, enabled = true) {
  const [snapshot, set] = useState<Awaited<ReturnType<typeof request>>>()
  const [error, fail] = useState('')
  const [readError, report] = useState('')
  const [pending, wait] = useState(false)
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const id = ++seq.current
    try {
      const result = await request()
      if (id === seq.current) {
        set(result)
        report('')
      }
    } catch (e) {
      if (id === seq.current) report((e as Error).message)
    }
  }, [])
  const data = snapshot?.data
  const busy = !!data?.stage || !!data?.active
  useEffect(() => {
    if (!enabled || (editing && !busy) || pending) return
    void reload()
    const timer = window.setInterval(
      () => {
        if (!document.hidden) void reload()
      },
      busy ? 1400 : 20000,
    )
    window.addEventListener('focus', reload)
    return () => {
      seq.current++
      clearInterval(timer)
      window.removeEventListener('focus', reload)
    }
  }, [busy, pending, reload, editing, enabled])
  async function change(method: 'POST' | 'DELETE' | 'PUT', path: string, config?: Config) {
    if (!snapshot?.tag || pending || busy) return false
    wait(true)
    fail('')
    try {
      await request(path, {
        method,
        headers: {
          'If-Match': snapshot.tag,
          'X-Sync-Version': String(snapshot.data.version),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(config),
      })
      return true
    } catch (e) {
      fail((e as Error).message)
      return false
    } finally {
      await reload()
      wait(false)
    }
  }
  return {
    data,
    pending,
    busy,
    error: error || readError,
    change,
    reset: () => fail(''),
    refresh: () => {
      fail('')
      void reload()
    },
  }
}
