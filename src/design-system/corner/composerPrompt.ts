import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Let a decision stay owned by its message while keeping it above the active editor.
export const ComposerContext = createContext<{
  headerTarget: HTMLSpanElement | null
  actionTarget: HTMLSpanElement | null
  target: HTMLDivElement | null
  focus: () => void
  suggest: (text: string) => void
  pending: boolean
  hasDraft: boolean
} | null>(null)

export function useComposerPrompt() {
  const composer = useContext(ComposerContext)
  return {
    pending: composer?.pending,
    hasDraft: composer?.hasDraft,
    focus: composer?.focus,
    suggest: composer?.suggest,
    header: (content: ReactNode) => composer?.headerTarget && createPortal(content, composer.headerTarget),
    action: (content: ReactNode) => composer?.actionTarget && createPortal(content, composer.actionTarget),
    render: (content: ReactNode) =>
      composer ? composer.target && createPortal(content, composer.target) : content,
  }
}
