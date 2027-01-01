import { useEffect, useState, useRef, useCallback } from 'react'
import { example } from '../repository'
import type { Library } from './model'

// Both roles share one library. Its ETag can differ from the active workspace revision.
const readerEndpoint = '/api/v1/workspaces/ic/tech-blogs'

async function request(path: string, signal?: AbortSignal, write?: { etag: string; body: object }) {
  if (example) throw Error('Open Tech blogs in your personal workspace.')
  const response = await fetch(readerEndpoint + path, {
    signal,
    cache: 'no-store',
    ...(write && {
      method: path === '/runs' ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json', 'If-Match': write.etag },
      body: JSON.stringify(write.body),
    }),
  })
  if (!response.ok)
    throw Error((await response.json().catch(() => null))?.title || 'Could not reach the blog reader.')
  return response
}

export async function readerRequest<T>(path: string, signal: AbortSignal): Promise<T> {
  return (await request(path, signal)).json()
}

export function useLibrary(mode: 'reader' | 'preview' | undefined) {
  const [index, set] = useState<{ library: Library; etag: string | null }>()
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [reload, bump] = useState(0)
  const started = useRef(false)
  const refresh = useCallback(() => bump((n) => n + 1), [])
  useEffect(() => {
    if (example || !mode) {
      set(undefined)
      fail('')
      started.current = false
      return
    }
    if (mode === 'preview') started.current = false
    const controller = new AbortController()
    const signal = controller.signal
    let timer: number
    async function load() {
      try {
        const response = await request('', signal)
        const etag = response.headers.get('etag')
        const library: Library = await response.json()
        if (signal.aborted) return
        if (mode === 'reader' && !etag) throw Error('Missing blog library revision. Try again.')
        if (mode === 'reader' && etag && !started.current && !library.version && !library.syncing) {
          await request('/runs', signal, { etag, body: {} })
          started.current = true
          library.syncing = true
        }
        if (signal.aborted) return
        fail('')
        set({ library, etag })
        timer = window.setTimeout(load, library.syncing ? 1100 : 60000)
      } catch (e) {
        if (!signal.aborted) fail((e as Error).message)
      }
    }
    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [mode, reload])

  async function change(path: string, body: object) {
    if (mode !== 'reader' || !index?.etag || pending) return
    wait(true)
    fail('')
    try {
      await request(path, undefined, { etag: index.etag, body })
      refresh()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return {
    library: index?.library,
    pending,
    error,
    change,
    retry: () => {
      fail('')
      started.current = false
      refresh()
    },
  }
}
