import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import type { RecordItem } from './workspace'

/** The page owns its filters and selection. Only the mounted, active view publishes them. */
export type ReadingView = {
  page: string
  layout: string
  article?: {
    id: string
    title: string
    publisher: string
    snapshot: (
      question: string,
    ) => ReturnType<typeof import('./domains/workspace/blogs/articleContext').articleSnapshot>
  }
  rows?: RecordItem[]
  focus?: RecordItem
  selectedClaimId?: string
  selectedConceptId?: string
  trace?: import('./domains/workspace/knowledgeTrace').Trace
  filters?: string[]
  summary?: Record<string, string | number>
}

const Current = createContext<ReadingView | undefined>(undefined)
const Publish = createContext<((view?: ReadingView) => void) | undefined>(undefined)

export function ReadingProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<ReadingView>()
  return (
    <Publish.Provider value={setView}>
      <Current.Provider value={view}>{children}</Current.Provider>
    </Publish.Provider>
  )
}

export function useReadingView(view?: ReadingView) {
  const publish = useContext(Publish)
  useLayoutEffect(() => {
    if (!view || !publish) return
    publish(view)
    return () => publish(undefined)
  }, [view, publish])
}

export function useCurrentView() {
  return useContext(Current)
}
