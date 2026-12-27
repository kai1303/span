import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { motion, useIsPresent } from 'motion/react'
import { useControlMotion } from '../motion'
import { positionLayer, type Placement } from '../placement'
import './popover.css'

type LayerProps = {
  anchor: RefObject<HTMLElement | null>
  placement?: Placement
  tooltip?: boolean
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
  const present = useIsPresent()
  const { reveal } = useControlMotion()
  useLayoutEffect(() => {
    const panel = ref.current!,
      button = anchor.current!
    if (!present) return
    panel.showPopover()
    function place() {
      const { x, y } = positionLayer(
        placement,
        button.getBoundingClientRect(),
        { width: panel.offsetWidth, height: panel.offsetHeight },
        { width: document.documentElement.clientWidth, height: window.innerHeight },
      )
      panel.style.left = x + 'px'
      panel.style.top = y + 'px'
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
  return (
    <motion.div
      {...reveal}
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
    </motion.div>
  )
}
