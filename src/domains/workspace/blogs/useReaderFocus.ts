import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { animate, useReducedMotion } from 'motion/react'

// Keep the first visible block at the same height as lines wrap at the new width.
function readingAnchor(reader: HTMLElement) {
  const pane = reader.querySelector<HTMLElement>('.blog-scroll')
  if (!pane?.scrollTop) return
  const top = pane.getBoundingClientRect().top
  const blocks = pane.querySelectorAll('.blog-page h1, .blog-prose :is(h2,h3,h4,h5,p,li,figure,pre,table)')
  for (const block of blocks) {
    const rect = block.getBoundingClientRect()
    if (rect.bottom <= top || !rect.height) continue
    const offset = rect.top
    return () => {
      if (block.isConnected) pane.scrollTop += block.getBoundingClientRect().top - offset
    }
  }
}

export function useReaderFocus() {
  const reader = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState(false)
  const progress = useRef(0)
  const restore = useRef<(() => void) | undefined>(undefined)
  const reduced = useReducedMotion()
  const toggle = useCallback(() => {
    if (reader.current) restore.current = readingAnchor(reader.current)
    setFocus((value) => !value)
  }, [])
  useEffect(() => {
    if (!focus) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) toggle()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [focus, toggle])

  useLayoutEffect(() => {
    const root = reader.current
    const shell = root?.closest<HTMLElement>('.em')
    const target = focus ? 1 : 0
    if (!root || !shell || progress.current === target) return
    const clear = () => {
      shell.style.removeProperty('--reader-progress')
      delete root.dataset.transitioning
    }
    const finish = () => {
      progress.current = target
      clear()
      restore.current?.()
      restore.current = undefined
    }
    if (reduced) return finish()
    const frame = (value: number) => {
      progress.current = value
      shell.style.setProperty('--reader-progress', String(value))
      restore.current?.()
    }
    root.dataset.transitioning = 'true'
    frame(progress.current)
    const movement = animate(progress.current, target, {
      duration: 0.32,
      ease: [0.22, 0.7, 0.25, 1],
      onUpdate: frame,
      onComplete: finish,
    })
    const release = () => {
      restore.current = undefined
    }
    root.addEventListener('wheel', release, { passive: true })
    root.addEventListener('touchstart', release, { passive: true })
    return () => {
      movement.stop()
      clear()
      root.removeEventListener('wheel', release)
      root.removeEventListener('touchstart', release)
    }
  }, [focus, reduced])
  return { reader, focus, toggle }
}
