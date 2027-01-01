import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { animate, motion, useReducedMotion } from 'motion/react'
import { ListTree } from 'lucide-react'
import { Button, Popover } from '../../../design-system/primitives'
import './contents.css'

type Section = { heading: HTMLElement; label: string; depth: number }
const title = 'Table of contents'

// Use the rendered headings so inline formatting and duplicate titles work without changing the route.
function sections(root: HTMLElement): Section[] {
  const headings = Array.from(root.querySelectorAll<HTMLElement>('.blog-prose :is(h2,h3,h4,h5)'))
  const levels: string[] = []
  const entries: Section[] = []
  for (const heading of headings) {
    const label = heading.textContent?.trim()
    if (!label) continue
    while (levels.length && levels[levels.length - 1] >= heading.tagName) levels.pop()
    entries.push({ heading, label, depth: levels.length })
    levels.push(heading.tagName)
  }
  const start = root.querySelector('h1')
  if (entries.length && start) entries.unshift({ heading: start, label: 'Top of article', depth: 0 })
  return entries
}

export function useArticleContents(scroll: RefObject<HTMLDivElement | null>, nodes?: readonly unknown[]) {
  const [items, setItems] = useState<Section[]>([])
  const [active, select] = useState(0)
  const rail = useRef<HTMLElement>(null)
  const jumpPosition = useRef<number | undefined>(undefined)
  const animation = useRef<{ stop(): void } | null>(null)
  const marker = useId()
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    const root = scroll.current
    if (!nodes || !root) return
    const entries = sections(root)
    setItems(entries)
    if (!entries.length) return
    jumpPosition.current = undefined
    const interrupt = () => {
      if (!animation.current) return
      animation.current.stop()
      animation.current = null
      jumpPosition.current = undefined
      track()
    }
    const track = () => {
      // Several short sections can share the same final scroll position.
      if (animation.current || jumpPosition.current === root.scrollTop) return
      jumpPosition.current = undefined
      const threshold = root.getBoundingClientRect().top + 48
      let index = 0
      if (root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1) {
        index = entries.length - 1
      } else if (root.scrollTop > 0) {
        while (
          index + 1 < entries.length &&
          entries[index + 1].heading.getBoundingClientRect().top <= threshold
        ) {
          index++
        }
      }
      select(index)
    }
    const observer = new ResizeObserver(track)
    observer.observe(root)
    const page = root.querySelector('.blog-page')
    if (page) observer.observe(page)
    root.addEventListener('scroll', track)
    const inputs = ['wheel', 'pointerdown', 'touchstart', 'keydown']
    for (const input of inputs) root.addEventListener(input, interrupt, { passive: true })
    track()
    return () => {
      animation.current?.stop()
      animation.current = null
      for (const input of inputs) root.removeEventListener(input, interrupt)
      root.removeEventListener('scroll', track)
      observer.disconnect()
    }
  }, [scroll, nodes])
  useLayoutEffect(() => {
    const list = rail.current
    const current = list?.querySelector<HTMLElement>('[aria-current]')
    if (!list || !current) return
    const bounds = list.getBoundingClientRect()
    const row = current.getBoundingClientRect()
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom
  }, [active, items])
  if (!items.length) return null
  function jump(heading: HTMLElement, index: number) {
    const root = scroll.current
    if (!root) return
    animation.current?.stop()
    animation.current = null
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
    select(index)
    const start = root.scrollTop
    const destination = () => {
      if (!index) return 0
      const top = root.scrollTop + heading.getBoundingClientRect().top - root.getBoundingClientRect().top - 24
      return Math.max(0, Math.min(top, root.scrollHeight - root.clientHeight))
    }
    const finish = () => {
      root.scrollTop = destination()
      jumpPosition.current = root.scrollTop
      animation.current = null
    }
    const distance = Math.abs(destination() - start)
    if (reduced || distance < 2) return finish()
    animation.current = animate(0, 1, {
      duration: Math.min(0.55, 0.24 + distance / 8000),
      ease: [0.22, 0.65, 0.28, 1],
      onUpdate: (progress) => {
        // Images can load above the destination during a long jump.
        root.scrollTop = start + (destination() - start) * progress
      },
      onComplete: finish,
    })
  }
  const links = (close?: () => void) =>
    items.map(({ heading, label, depth }, i) => (
      <Button
        key={i}
        className="blog-section"
        style={{ paddingLeft: 12 + depth * 13 }}
        aria-current={active === i ? 'location' : undefined}
        data-initial={active === i || undefined}
        data-active={active === i || undefined}
        onClick={() => {
          close?.()
          jump(heading, i)
        }}
      >
        {!close && active === i && (
          <motion.span
            aria-hidden
            className="blog-section-marker"
            layoutId={reduced ? undefined : marker}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          />
        )}
        {label}
      </Button>
    ))
  return {
    active,
    menu: (
      <Popover
        label={title}
        title={title}
        className="quiet blog-contents-trigger"
        surface="ds-panel blog-contents-menu"
        trigger={
          <>
            <ListTree />
            <span>Contents</span>
          </>
        }
      >
        {(close) => (
          <>
            <h2>{title}</h2>
            {links(close)}
          </>
        )}
      </Popover>
    ),
    rail: (
      <motion.aside
        className="blog-contents"
        aria-label={title}
        ref={rail}
        initial={reduced ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <h2>{title}</h2>
        {links()}
      </motion.aside>
    ),
  }
}
