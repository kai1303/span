import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { draftItem, type Kind, type RecordItem } from '../workspace'
import { createShortcutReader, shortcutBlocked } from './shortcuts'
import { pagePath, readRoute, routeFor } from './navigation'

const holdDelay = 300

export function useNavigation() {
  const [{ page, id }, route] = useState(readRoute)
  const [list, remember] = useState(page)
  const focus = useRef<HTMLElement | null>(null)
  const [editing, edit] = useState<RecordItem | null>(null)
  const [ticket, setTicket] = useState<{ id: string; review?: () => void; pressedAt?: number }>()
  const [searching, search] = useState(false)
  const [drawer, show] = useState(false)
  const close = () => {
    show(false)
    search(false)
    edit(null)
    setTicket(undefined)
  }
  const go = (path: string) => {
    close()
    const target = readRoute('#/' + path)
    if (id && target.id === id && ['team', 'stakeholders'].includes(target.page.key)) {
      history.replaceState(history.state, '', '#/' + path)
      route(target)
      return
    }
    location.hash = '/' + path
  }
  const href = (item: RecordItem) => '#/' + routeFor(item, page)
  const preview = (item: RecordItem, review?: () => void, pressedAt?: number) => {
    close()
    setTicket({ id: item.id, review, pressedAt })
  }
  // A tap pins the preview. Holding Space keeps it open only until release.
  useLayoutEffect(() => {
    const start = ticket?.pressedAt
    if (start == null) return
    const release = (event: KeyboardEvent) => {
      if (event.key !== ' ') return
      window.removeEventListener('keyup', release)
      if (event.timeStamp - start >= holdDelay) setTicket(undefined)
    }
    window.addEventListener('keyup', release)
    return () => window.removeEventListener('keyup', release)
  }, [ticket])
  const open = (item: RecordItem) => {
    close()
    if (item.id === id) return
    if (!id && document.activeElement instanceof HTMLElement) {
      focus.current = ticket
        ? (Array.from(document.querySelectorAll<HTMLElement>('[data-record-row]')).find(
            (el) => el.dataset.recordRow === item.id && el.getClientRects().length,
          ) ?? null)
        : document.activeElement
    }
    history.pushState({ workspaceDetail: true }, '', href(item))
    route(readRoute())
  }
  const back = () => {
    if (history.state?.workspaceDetail) history.back()
    else {
      history.replaceState(null, '', '#/' + pagePath(page))
      remember(page)
      route(readRoute())
    }
  }
  const create = (kind: Kind, preset?: Partial<RecordItem>) => {
    close()
    edit({
      ...draftItem(kind),
      status: kind === 'project' || kind === 'issue' ? 'Backlog' : 'Planned',
      ...preset,
    })
  }
  useLayoutEffect(() => {
    if (id || !focus.current) return
    const trigger = focus.current
    focus.current = null
    const target = trigger.querySelector<HTMLElement>('[data-row-title]') ?? trigger
    target.focus({ preventScroll: true })
  }, [id])
  useEffect(() => {
    function change() {
      close()
      const next = readRoute()
      if (!next.id) remember(next.page)
      route(next)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    const read = createShortcutReader()
    function key(e: KeyboardEvent) {
      const blocked = shortcutBlocked(e)
      const action = read(e, blocked)
      if (blocked) return
      if (e.key === 'Escape' && !e.repeat) {
        if (ticket) setTicket(undefined)
        else if (drawer) show(false)
        else if (id) back()
      }
      if (!action) return
      e.preventDefault()
      if (action === 'search') {
        close()
        search(true)
      } else if (action === 'projects') go(action)
      else create(action)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [id, page, drawer, ticket])
  return {
    page,
    list,
    id,
    editing,
    edit,
    ticket,
    preview,
    searching,
    search,
    drawer,
    show,
    close,
    go,
    open,
    create,
    href,
    back,
  }
}
