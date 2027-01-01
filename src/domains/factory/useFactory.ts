import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { endpoint, example } from '../workspace/repository'
import { capacity, liveUpdates, mergeBoard, mergeEvent, type Run, type Board } from './model'
import { sampleFactory } from './example'

const base = endpoint + '/factory'
export function useFactory(now: number, enabled: boolean, selected?: string, historyOpen = false) {
  const [live, setBoard] = useState<Board>()
  // The example workspace clock becomes available after its records load.
  const board = useMemo(() => (example ? sampleFactory(now) : live), [now, live])
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  const revision = useRef('')
  const writing = useRef(false)
  const waiting = useRef<Array<() => void>>([])
  const generation = useRef(0)
  const snapshot = useRef<Board | undefined>(undefined)
  const refreshPending = useRef(false)
  const slots = capacity(board)
  const { ids, refreshMs } = liveUpdates(slots.live, selected)
  const request = useCallback(
    async (path = '', body?: unknown, method = 'POST', discussion = false) => {
      if (example || (!enabled && (path || body !== undefined))) return
      // A discussion checkpoint is itself a board write. Wait for any existing
      // mutation and prevent polling from superseding its follow-up GET.
      while (discussion && writing.current) {
        await new Promise<void>((resolve) => waiting.current.push(resolve))
      }
      if (writing.current) {
        if (body === undefined) refreshPending.current = true
        return
      }
      const started = snapshot.current
      const write = body !== undefined
      const id = ++generation.current
      if (write || discussion) {
        writing.current = true
        setBusy(true)
      }
      try {
        const response = await fetch(
          base + path,
          write
            ? {
                method,
                headers: {
                  'Content-Type': 'application/json',
                  'If-Match': revision.current,
                  'X-Factory-Version': String(board?.version),
                },
                body: JSON.stringify(body),
              }
            : { cache: 'no-store' },
        )
        const data = await response.json()
        if (id !== generation.current) return
        if (!response.ok) throw Error(data.title || 'Factory unavailable.')
        if (!Array.isArray(data?.runs)) throw Error('Factory history is unavailable.')
        const current = snapshot.current
        if (current && data.version < current.version) return
        // Write responses omit the optional GitHub selection list.
        if (write && !data.available && current?.available) {
          data.available = current.available.filter(
            (slug) => !data.repositories.some((path: string) => data.origins?.[path] === slug),
          )
        }
        revision.current = response.headers.get('ETag') ?? ''
        snapshot.current = mergeBoard(current, data, started)
        setBoard(snapshot.current)
        report('')
        return snapshot.current
      } catch (e) {
        if (id === generation.current)
          report(e instanceof Error ? e.message : 'Cannot reach the local factory.')
      } finally {
        if (write || discussion) {
          writing.current = false
          waiting.current.splice(0).forEach((resume) => resume())
          setBusy(false)
          if (refreshPending.current) {
            refreshPending.current = false
            void latest.current()
          }
        }
      }
    },
    [board?.version, enabled],
  )
  const latest = useRef<() => void>(request)
  latest.current = request
  // The dock needs a count on every page. Only refresh periodically while a list is visible.
  const interval = enabled || historyOpen ? refreshMs : undefined
  useEffect(() => {
    if (example) return
    const reload = () => void latest.current()
    if (interval || !snapshot.current) reload()
    window.addEventListener('focus', reload)
    const timer = interval && window.setInterval(reload, interval)
    return () => {
      window.removeEventListener('focus', reload)
      window.clearInterval(timer)
      if (!writing.current) generation.current++
    }
  }, [interval])
  const streams = useRef(new Map<string, () => void>())
  useEffect(() => {
    const subscriptions = streams.current
    const wanted = enabled && !example && ids ? ids.split(',') : []
    for (const [id, close] of subscriptions) {
      if (!wanted.includes(id)) {
        close()
        subscriptions.delete(id)
      }
    }
    for (const id of wanted) {
      if (subscriptions.has(id)) continue
      const stream = new EventSource(base + '/runs/' + id + '/events')
      let timer: number
      let closed = false
      function finish() {
        if (closed) return
        closed = true
        stream.close()
        timer = window.setTimeout(() => latest.current(), 300)
      }
      stream.onmessage = (e) => {
        if (closed) return
        const run = JSON.parse(e.data) as Run | null
        if (!run) return finish()
        if (snapshot.current) {
          const previous = snapshot.current.runs.find((r) => r.id === id)
          snapshot.current = mergeEvent(snapshot.current, id, run)
          setBoard(snapshot.current)
          // The Testing checkpoint increments the board version. Refresh it
          // once on entry so Stop run and other actions use the new revision.
          if (previous && previous.stage !== 'verifying' && run.stage === 'verifying') void latest.current()
        }
      }
      stream.onerror = finish
      subscriptions.set(id, () => {
        closed = true
        stream.close()
        window.clearTimeout(timer)
      })
    }
  }, [ids, enabled])
  useEffect(() => {
    const subscriptions = streams.current
    return () => {
      subscriptions.forEach((close) => close())
      subscriptions.clear()
    }
  }, [])
  const refreshDiscussion = useCallback(() => request('', undefined, 'GET', true), [request])
  return { board, request, refreshDiscussion, error, busy, ...slots }
}
