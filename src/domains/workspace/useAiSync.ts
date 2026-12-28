import { useCallback, useEffect, useRef, useState } from 'react'
import { endpoint } from './repository'
import type { KnowledgeChange } from './knowledge'
import type { SyncState, planFor } from './syncReview'
const base = endpoint + '/ai-sync'
async function request(path = '', options?: RequestInit) {
  const response = await fetch(base + path, { cache: 'no-store', ...options })
  if (!response.headers.get('content-type')?.includes('json')) throw Error('AI sync is unavailable.')
  const data = await response.json()
  if (!response.ok) throw Error(data.title ?? 'Could not load AI sync.')
  return { data, tag: response.headers.get('etag') ?? '' }
}
export function useAiSync(open: boolean, clock = Date.now) {
  const [snapshot, set] = useState<{ data: SyncState; tag: string }>()
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const [readError, reportRead] = useState('')
  const [url, login] = useState('')
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const n = ++seq.current
    try {
      const next = await request()
      if (n === seq.current) {
        reportRead('')
        set(next)
        if (next.data.stage !== 'Waiting for Google') login('')
      }
      return next
    } catch (e) {
      if (n === seq.current) reportRead((e as Error).message)
    }
  }, [])
  const data = snapshot?.data
  useEffect(() => {
    if (open) {
      fail('')
      void reload()
    }
  }, [open, reload])
  useEffect(() => {
    if (!data?.stage) return
    const timer = window.setInterval(() => void reload(), 1200)
    return () => window.clearInterval(timer)
  }, [data?.stage, reload])
  // The scheduler wakes every 25 seconds. Wait until the due time, then let
  // the existing stage poller take over while extraction is in progress.
  useEffect(() => {
    const next = data?.knowledge?.next
    if (!open || pending || data?.stage || !next) return
    const timer = window.setTimeout(() => void reload(), Math.max(0, next * 1000 - clock()) + 25000)
    return () => window.clearTimeout(timer)
  }, [open, pending, data, clock, reload])

  async function run(action: () => Promise<void>) {
    if (pending || data?.stage || !snapshot?.tag) return false
    wait(true)
    fail('')
    try {
      await action()
      return true
    } catch (e) {
      fail((e as Error).message)
      return false
    } finally {
      await reload()
      wait(false)
    }
  }
  async function start(plan: NonNullable<ReturnType<typeof planFor>>) {
    return run(async () => {
      const tab = plan.gmailText ? window.open('about:blank', '_blank') : null
      if (tab) tab.opener = null
      try {
        const result = await request('/runs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'If-Match': snapshot!.tag },
          body: JSON.stringify(plan),
        })
        if (result.data.url?.startsWith('https://accounts.google.com/')) {
          login(result.data.url)
          tab?.location.replace(result.data.url)
        } else tab?.close()
      } catch (e) {
        tab?.close()
        throw e
      }
    })
  }
  async function resolve(id: string, save?: () => Promise<void>) {
    return run(async () => {
      let current = snapshot!
      if (save) {
        await save()
        const next = await reload()
        if (!next) throw Error('Task saved. Refresh to update the queue.')
        current = next
      }
      await request('/suggestions/' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: { 'If-Match': current.tag, 'X-Sync-Version': String(current.data.version) },
      })
    })
  }
  async function knowledge(change: KnowledgeChange) {
    return run(async () => {
      await request('/knowledge' + change.path, {
        method: change.method,
        headers: {
          'If-Match': snapshot!.tag,
          'X-Sync-Version': String(snapshot!.data.version),
          'Content-Type': 'application/json',
        },
        body: 'body' in change ? JSON.stringify(change.body) : undefined,
      })
    })
  }
  return {
    knowledge,
    data,
    pending,
    error: readError || error,
    url,
    start,
    resolve,
    refresh: () => {
      fail('')
      void reload()
    },
  }
}
