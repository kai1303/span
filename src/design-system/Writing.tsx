import { LoadingIndicator } from './primitives'
import { lazy, Suspense } from 'react'
import type { RichTextProps } from './primitives/RichTextEditor'
const Content = lazy(() => import('./primitives/RichTextEditor'))
export function RichTextEditor(props: RichTextProps) {
  return (
    <Suspense fallback={<LoadingIndicator block label="Loading editor" />}>
      <Content {...props} />
    </Suspense>
  )
}
export type { RichTextProps }
export * from './primitives/WritingMenus'
