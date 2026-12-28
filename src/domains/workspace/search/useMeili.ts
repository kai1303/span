import { useEffect, useState } from 'react'
import { endpoint } from '../repository'
import type { Match } from './engine'

type Result = {
  key: string
  matches?: Match[]
  status: 'ready' | 'indexing' | 'fallback'
}

export function useMeili(query: string, revision: number, related: boolean) {
  const q = query.trim()
  const key = JSON.stringify([q, revision, related])
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    if (!q) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const deadline = window.setTimeout(() => {
      controller.abort()
      setResult({ key, status: 'fallback' })
    }, 30000)
    let timer = window.setTimeout(search, 65)
    async function search() {
      if (signal.aborted) return
      try {
        const response = await fetch(endpoint + '/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q, related }),
          cache: 'no-store',
          signal,
        })
        if (!response.ok) throw Error()
        const data = await response.json()
        if (signal.aborted) return
        if (data.revision !== revision) throw Error()
        if (response.status === 202) {
          setResult({ key, status: 'indexing' })
          timer = window.setTimeout(search, related ? 300 : 100)
          return
        }
        if (data.engine !== 'meilisearch' || !Array.isArray(data.hits)) throw Error()
        window.clearTimeout(deadline)
        setResult({ key, status: 'ready', matches: data.hits })
      } catch {
        window.clearTimeout(deadline)
        if (!signal.aborted) setResult({ key, status: 'fallback' })
      }
    }
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      window.clearTimeout(deadline)
    }
  }, [key, q, revision, related])
  const current = result?.key === key ? result : undefined
  const pending = !!q && (!current || current.status === 'indexing')
  // While Meilisearch builds a new revision, keep the current snapshot usable.
  return { pending, status: current?.status, matches: pending && !current ? empty : current?.matches }
}

const empty: Match[] = []
