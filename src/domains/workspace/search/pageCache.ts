import type { Match } from './engine.ts'
import type { Scope } from './query.ts'

type Page = { matches: Match[]; total: number; counts: Record<Scope, number> }

// Only cache the initial response, never callbacks, accumulated pages,
// projections, text snippets, in-progress requests or fallback results.
export function pageCache(capacity = 32, lifetime = 60000) {
  const pages = new Map<string, { page: Page; until: number; graph?: WeakRef<object> }>()
  return {
    get(key: string, graph?: object, now = performance.now()) {
      const hit = pages.get(key)
      if (!hit || now >= hit.until || (hit.graph ? !graph || hit.graph.deref() !== graph : !!graph)) return
      return hit.page
    },
    put(key: string, page: Page, graph?: object, now = performance.now()) {
      pages.delete(key)
      if (pages.size >= capacity) pages.delete(pages.keys().next().value!)
      pages.set(key, { page, until: now + lifetime, graph: graph ? new WeakRef(graph) : undefined })
    },
    remove(key: string) {
      pages.delete(key)
    },
  }
}
