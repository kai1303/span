import { useEffect, useMemo, useState } from 'react'
import { endpoint } from '../repository'
import type { Projection } from './knowledge'
import type { Match } from './engine'
import type { Criteria } from './operators'
import type { Scope } from './query'
import { pageCache } from './pageCache'

const cache = pageCache()

type Options = {
  enabled: boolean
  warm?: boolean
  projection?: Projection
  filters?: Criteria
  scope?: Scope
  newest?: boolean
  recent?: string[]
  page?: number
  pageSize?: number
}

type Result = {
  requestKey: object
  cached?: boolean
  matches?: Match[]
  total?: number
  counts?: Record<Scope, number>
  more?: () => void
  loadingMore?: boolean
  retry?: boolean
  status: 'ready' | 'indexing' | 'fallback'
}

export function useMeili(query: string, revision: number, related: boolean, options: Options) {
  const { enabled, warm, projection, page = 1, pageSize = 50, filters, scope, newest } = options
  const prepare = !enabled && !!warm
  const params = JSON.stringify({
    q: enabled ? query.trim() : '',
    related,
    pageSize,
    filters,
    scope,
    newest,
    recent: enabled ? options.recent : undefined,
    prepare,
  })
  const key = JSON.stringify([endpoint, revision, !!projection, params, page])
  // A new request owns its own pagination callbacks, including when a user
  // returns to a query whose last request was canceled.
  const requestKey = useMemo(
    () => ({ cached: enabled ? cache.get(key, projection) : undefined }),
    [enabled, key, projection],
  )
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    if (!enabled && !prepare) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let timer = window.setTimeout(() => void request(page), prepare ? 120 : 65)
    let deadline: number
    let busy = false
    async function request(number: number, previous?: Result) {
      if (signal.aborted || busy) return
      busy = true
      if (previous) setResult({ ...previous, loadingMore: true, retry: false })
      const timeout = new AbortController()
      deadline = window.setTimeout(() => timeout.abort(), 30000)
      const requestSignal = AbortSignal.any([signal, timeout.signal])
      let sendRows = false
      try {
        const digest = await projection?.digest()
        while (!requestSignal.aborted) {
          const knowledge = projection ? { digest, rows: sendRows ? projection.rows : undefined } : undefined
          const response = await fetch(endpoint + '/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"' },
            body: JSON.stringify({ ...JSON.parse(params), page: number, knowledge }),
            cache: 'no-store',
            signal: requestSignal,
          })
          if (!response.ok) {
            if (response.status === 412 && !signal.aborted) cache.remove(key)
            throw Error()
          }
          const data = await response.json()
          if (signal.aborted) return
          if (data.revision !== revision) throw Error()
          if (response.status === 202) {
            if (!prepare && !previous && !requestKey.cached) setResult({ requestKey, status: 'indexing' })
            if (projection && !sendRows && data.status === 'projection') {
              sendRows = true
              continue
            }
            if (prepare) return
            sendRows = false
            await new Promise<void>((resolve) => {
              timer = window.setTimeout(resolve, related ? 300 : 100)
            })
            continue
          }
          if (prepare) return
          if (
            data.engine !== 'meilisearch' ||
            data.page !== number ||
            !Array.isArray(data.hits) ||
            !data.counts
          )
            throw Error()
          const batch = { matches: data.hits as Match[], counts: data.counts, total: data.total }
          if (!previous) cache.put(key, batch, projection)
          const ready: Result = {
            ...batch,
            requestKey,
            status: 'ready',
            matches: previous ? [...(previous.matches ?? []), ...batch.matches] : batch.matches,
          }
          if (data.hasMore && data.hits.length) ready.more = () => void request(number + 1, ready)
          setResult(ready)
          return
        }
        throw Error()
      } catch {
        if (!signal.aborted && !prepare)
          setResult(
            previous ? { ...previous, loadingMore: false, retry: true } : { requestKey, status: 'fallback' },
          )
      } finally {
        busy = false
        window.clearTimeout(deadline)
      }
    }
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      window.clearTimeout(deadline)
    }
  }, [key, requestKey, params, revision, related, enabled, prepare, projection, page])
  const current: Result | undefined = !enabled
    ? undefined
    : result?.requestKey === requestKey
      ? result
      : requestKey.cached
        ? { requestKey, ...requestKey.cached, status: 'ready', cached: true }
        : undefined
  const pending = enabled && (!current || current.status === 'indexing')
  return { ...current, pending, matches: pending && !current ? empty : current?.matches }
}

const empty: Match[] = []
