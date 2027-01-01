import { useEffect, useState } from 'react'
import { endpoint, example } from './repository'
import type { RepositoryNode } from './knowledgeMap'

// This feed omits paths, source code and Spec Kit text. Do not fetch the Factory board for Knowledge.
export function useRepositoryGraph(enabled: boolean) {
  const [repositories, set] = useState<RepositoryNode[]>()
  useEffect(() => {
    if (!enabled || example) {
      set(undefined)
      return
    }
    let controller: AbortController | undefined
    async function refresh() {
      controller?.abort()
      const request = (controller = new AbortController())
      try {
        const response = await fetch(endpoint + '/integrations/repositories/graph', {
          cache: 'no-store',
          signal: request.signal,
        })
        if (!response.ok) throw Error()
        const next = await response.json()
        if (!Array.isArray(next?.repositories)) throw Error()
        // In-flight stage and check updates can share a persisted board version.
        if (!request.signal.aborted)
          set((old) => (JSON.stringify(old) === JSON.stringify(next.repositories) ? old : next.repositories))
      } catch {
        // Only an outstanding first read is undefined. A failed read contributes no repositories.
        if (!request.signal.aborted) set([])
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 15000)
    window.addEventListener('focus', refresh)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [enabled])
  return enabled ? repositories : undefined
}
