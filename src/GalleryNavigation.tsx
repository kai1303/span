import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownRight, ChevronRight, Component, Play, Search, X } from 'lucide-react'
import { motion } from 'motion/react'
import {
  Anchor,
  Button,
  CommandPalette,
  KeyboardShortcut,
  Switcher,
  Tooltip,
  useControlMotion,
  type Command,
} from './design-system'
import { SpanBrand } from './design-system/SpanBrand'
import { examples, sections } from './galleryCatalog'
import './gallery-navigation.css'

type Entry = keyof typeof examples
const names = Object.keys(examples) as Entry[]
const alphabetical = [...names].sort()
const prefix = '#component-'
function selected() {
  const name = location.hash.slice(prefix.length)
  return location.hash.startsWith(prefix) && Object.hasOwn(examples, name) ? (name as Entry) : undefined
}
function jump(name: Entry) {
  const [section, , target] = examples[name]
  const el = document.getElementById(target ?? section)
  if (!el) return
  el.tabIndex = -1
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'start' })
}

export const galleryCommands: Command[] = names.map((name) => {
  const [section, tip] = examples[name]
  return {
    id: name,
    label: name,
    group: sections[section],
    keywords: [sections[section], name.replace(/([a-z])([A-Z])/g, '$1 $2'), tip].join(' '),
    type: 'record',
    caption: sections[section],
    icon: <Component />,
    onSelect: () => {
      if (selected() === name) requestAnimationFrame(() => jump(name))
      else location.hash = prefix + name
    },
  }
})

export function GalleryNavigation() {
  const [find, open] = useState(false)
  const [current, select] = useState(selected)
  const { update } = useControlMotion()
  const bar = useRef<HTMLElement>(null)
  const search = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const header = bar.current!
    const page = header.parentElement!
    const resize = () => (page.style.scrollPaddingTop = header.offsetHeight + 12 + 'px')
    const observer = new ResizeObserver(resize)
    observer.observe(header)
    resize()
    if (current) jump(current)
    else document.getElementById(location.hash.slice(1))?.scrollIntoView()
    return () => observer.disconnect()
  }, [current])
  useEffect(() => {
    function navigate() {
      select(selected())
    }
    function shortcut(e: KeyboardEvent) {
      if (
        e.key !== '/' ||
        e.repeat ||
        e.defaultPrevented ||
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return
      if (
        document.querySelector('dialog[open],:popover-open') ||
        (e.target instanceof Element && e.target.closest('input,textarea,[contenteditable=true]'))
      )
        return
      e.preventDefault()
      open(true)
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('keydown', shortcut)
    }
  }, [])
  return (
    <>
      <header ref={bar} className="gallery-bar">
        <nav className="lib-nav line" aria-label="Gallery">
          <Anchor className="line" href="/">
            <SpanBrand />
          </Anchor>
          <ChevronRight />
          <Anchor href="#components" className="gallery-home">
            Design system
          </Anchor>
          <Button
            ref={search}
            className="gallery-find line"
            aria-label="Find a component"
            aria-keyshortcuts="/"
            aria-haspopup="dialog"
            onClick={() => open(true)}
          >
            <Search />
            <span>Find a component</span>
            <KeyboardShortcut keys={['/']} />
          </Button>
          <Anchor className="line end" href="/?example" aria-label="Example workspace">
            <Play /> <span>Example workspace</span>
          </Anchor>
        </nav>
        {current && (
          <motion.div key={current} {...update} className="gallery-tip line">
            <Button
              variant="quiet"
              onClick={() => jump(current)}
              aria-label={'Go to ' + current + ' example'}
            >
              <ArrowDownRight />
              {current}
            </Button>
            <span role="status">{examples[current][1]}</span>
            <Tooltip
              hint="Dismiss hint"
              aria-label="Dismiss hint"
              variant="quiet"
              className="end"
              onClick={() => {
                history.replaceState(history.state, '', location.pathname + location.search)
                select(undefined)
                search.current?.focus({ preventScroll: true })
              }}
            >
              <X />
            </Tooltip>
          </motion.div>
        )}
      </header>
      {find && (
        <CommandPalette
          label="Find a component"
          placeholder="Search components by name or action…"
          commands={galleryCommands}
          onClose={() => open(false)}
        />
      )}
    </>
  )
}

export function SectionIndex() {
  const [view, setView] = useState('Sections')
  return (
    <div id="components" className="gallery-index">
      <div className="line gallery-index-heading">
        <h1>Components</h1>
        <small>{names.length} components</small>
        <Switcher
          fit
          className="end"
          label="Browse gallery"
          options={['Sections', 'All components']}
          value={view}
          panelId="gallery-links"
          onChange={setView}
        />
      </div>
      <div className="gallery-links" id="gallery-links" role="tabpanel" aria-label={view}>
        {view === 'All components'
          ? alphabetical.map((name) => (
              <Anchor key={name} href={prefix + name}>
                {name}
              </Anchor>
            ))
          : Object.entries(sections).map(([id, label]) => (
              <Anchor key={id} href={'#' + id}>
                {label}
              </Anchor>
            ))}
      </div>
    </div>
  )
}
