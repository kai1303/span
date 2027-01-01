import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { motion, useIsPresent } from 'motion/react'
import { useControlMotion } from '../motion'
import { positionLayer, type Placement } from '../placement'
import './popover.css'

type LayerProps = {
  anchor: RefObject<HTMLElement | SVGElement | null>
  placement?: Placement
  tooltip?: boolean | 'preview'
  close: (restore?: boolean) => void
  children: ReactNode
  id: string
  label: string
  className: string
  dialog?: boolean
}

// Keep the layer in the same form and theme, but above clipping panes and native dialogs.
export function Layer({
  anchor,
  close,
  children,
  id,
  label,
  className,
  dialog,
  placement = 'start',
  tooltip,
}: LayerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const exiting = useRef(false)
  const present = useIsPresent()
  const { reveal, reduced } = useControlMotion()
  const transition =
    tooltip === 'preview' && !reduced
      ? {
          initial: { opacity: 0, scale: 0.98 },
          animate: { opacity: 1, scale: 1 },
          transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const },
          exit: { opacity: 0, scale: 0.99, transition: { duration: 0.12, ease: 'easeOut' as const } },
        }
      : reveal
  useLayoutEffect(() => {
    const panel = ref.current!,
      button = anchor.current!
    if (!present) {
      exiting.current = true
      return
    }
    // A quick reopen can reuse a fading layer underneath a newly opened chat.
    // Rejoin the native top layer above it, preserving the mounted contents.
    if (exiting.current && panel.matches(':popover-open')) panel.hidePopover()
    exiting.current = false
    panel.showPopover()
    function place() {
      const bounds = button.getBoundingClientRect()
      // Leave neighboring inline links visible without drifting far from the trigger in long text.
      const paragraph = tooltip === 'preview' ? button.closest('p')?.getBoundingClientRect() : undefined
      const { x, y } = positionLayer(
        placement,
        paragraph && paragraph.height <= bounds.height + 64 ? paragraph : bounds,
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: document.documentElement.clientWidth, height: window.innerHeight },
      )
      panel.style.left = x + 'px'
      panel.style.top = y + 'px'
      if (tooltip === 'preview') panel.style.transformOrigin = y < bounds.top ? 'bottom' : 'top'
    }
    function outside(e: Event) {
      if (
        !panel.contains(e.target as Node) &&
        (typeof placement === 'object' || !button.contains(e.target as Node))
      )
        close(false)
    }
    place()
    if (!tooltip) {
      const initial = Array.from(panel.querySelectorAll<HTMLElement>('[data-initial]')).find(
        (el) => el.getClientRects().length,
      )
      const target =
        initial ??
        panel.querySelector<HTMLElement>('[role=tab][aria-selected=true]:enabled') ??
        panel.querySelector<HTMLElement>('button:enabled, input:enabled') ??
        panel
      target.focus({ preventScroll: true })
      panel.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
    }
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    observer.observe(button)
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [anchor, close, present, placement, tooltip])
  // Inline links may live inside Markdown paragraphs.
  const Surface = tooltip ? motion.span : motion.div
  return (
    <Surface
      {...transition}
      popover="manual"
      ref={ref}
      id={id}
      tabIndex={tooltip ? undefined : -1}
      inert={!present}
      aria-hidden={!present || undefined}
      role={tooltip ? 'tooltip' : dialog ? 'dialog' : undefined}
      aria-label={dialog ? label : undefined}
      className={'ds-popover ' + className}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    >
      {children}
    </Surface>
  )
}
