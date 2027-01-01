import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useMotionValue } from 'motion/react'
import type { DetailLayout } from '../../../design-system/RadialMap'

// Wait for the destination, including hash navigation, before revealing the chart on small screens.
export function useSourceNavigation(current: string | undefined, pick: (id: string) => void) {
  const [detailLayout, onDetailLayoutChange] = useState<DetailLayout>('Sankey')
  const chart = useRef<HTMLDivElement>(null)
  // Separate the two directions so previews never feed back into selection or discovery.
  const preview = useMotionValue<readonly string[]>([])
  const highlighted = useMotionValue<string | undefined>(undefined)
  const onHighlight = useCallback(
    (id?: string) => {
      if (id && preview.get().length) preview.set([])
      highlighted.set(id)
    },
    [highlighted, preview],
  )
  const onPreview = useCallback(
    (id?: string) => {
      if (id) highlighted.set(undefined)
      preview.set(id ? [id] : [])
    },
    [preview, highlighted],
  )
  const pending = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (!current || pending.current !== current) return
    pending.current = undefined
    chart.current?.focus({ preventScroll: true })
    chart.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  function follow(id: string) {
    pending.current = id
    onDetailLayoutChange('Sankey')
    pick(id)
  }
  return {
    chart,
    inspector: { follow, highlighted, onPreview },
    layout: { detailLayout, onDetailLayoutChange, preview, onHighlight },
  }
}
export type SourceInteraction = ReturnType<typeof useSourceNavigation>['inspector']
