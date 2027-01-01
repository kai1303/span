import { createContext, useContext, type ReactNode } from 'react'
import { useLibrary } from './useLibrary'

const LibraryContext = createContext<ReturnType<typeof useLibrary> | null>(null)

// Keep the loaded index across Home and Tech blogs while the page itself remounts.
export function BlogLibrary({ page, children }: { page?: string; children: ReactNode }) {
  const mode = page === 'home' ? 'preview' : page === 'blogs' ? 'reader' : undefined
  const library = useLibrary(mode)
  return <LibraryContext.Provider value={library}>{children}</LibraryContext.Provider>
}

export function useBlogLibrary() {
  const library = useContext(LibraryContext)
  if (!library) throw new Error('Tech blogs requires BlogLibrary')
  return library
}
