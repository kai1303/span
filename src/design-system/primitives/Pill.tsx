import type { ReactNode } from 'react'
import './pill.css'

type Props = {
  children: ReactNode
  tone?: 'neutral' | 'accent' | 'positive' | 'warning' | 'negative'
  title?: string
}

// Informational pills inherit the containing row's interaction and focus.
export function Pill({ children, tone = 'neutral', title }: Props) {
  return (
    <span className="pill ds-label-pill" data-tone={tone} title={title}>
      {children}
    </span>
  )
}
