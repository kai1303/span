import { createContext, use } from 'react'

// Rows and inline links share the active preview across list and detail views.
export const PreviewedRecord = createContext<string | undefined>(undefined)

export function usePreviewedLink(id?: string) {
  return (id && id === use(PreviewedRecord)) || undefined
}
