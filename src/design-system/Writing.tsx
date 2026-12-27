import { lazy, Suspense } from 'react'
import type { RichTextProps } from './primitives/RichTextEditor'
const Content = lazy(() => import('./primitives/RichTextEditor'))
export function RichTextEditor(props: RichTextProps) {
  return (
    <Suspense fallback={<small role="status">Loading editor…</small>}>
      <Content {...props} />
    </Suspense>
  )
}
export type { RichTextProps }
export * from './primitives/WritingMenus'
