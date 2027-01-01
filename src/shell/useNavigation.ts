import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { draftItem, type Kind, type RecordItem } from '../workspace'
import { createShortcutReader, isCreateAction, shortcutBlocked } from './shortcuts'
import { pagePath, readRoute, routeFor } from './navigation'
import type { WorkspaceRole } from './entry'
import { contributorRoute } from './contributorNavigation'
import type { FeedPosition } from '../domains/workspace/blogs/feed'

const holdDelay = 300
type Preview = { id: string; review?: () => void }

export function useNavigation(role: WorkspaceRole) {
  const currentRoute = role === 'ic' ? contributorRoute : readRoute
  const [{ page, id }, route] = useState(currentRoute)
  const [list, remember] = useState(page)
  const focus = useRef<HTMLElement | null>(null)
  const [editing, edit] = useState<RecordItem | null>(null)
  const [ticket, setTicket] = useState<Preview & { pressedAt?: number; parent?: Preview }>()
  const [searching, search] = useState<false | 'commands' | 'tasks'>(false)
  const searchField = useRef<HTMLInputElement>(null)
  const [drawer, show] = useState(false)
  const close = () => {
    show(false)
    search(false)
    edit(null)
    setTicket(undefined)
  }
  const go = (path: string) => {
    close()
    const target = currentRoute('#/' + path)
    if (id && target.id === id && ['team', 'stakeholders', 'services'].includes(target.page.key)) {
      history.replaceState(history.state, '', '#/' + path)
      route(target)
      return
    }
    location.hash = '/' + path
  }
  function find() {
    close()
    if (page.key === 'search' && !id) {
      searchField.current?.focus()
      searchField.current?.select()
    } else go('search')
  }
  function openArticle(article: string, position?: FeedPosition) {
    close()
    const hash = '#/blogs?article=' + encodeURIComponent(article)
    if (position) {
      history.replaceState({ ...history.state, blogFeed: position }, '')
      history.pushState({ blogReader: position }, '', hash)
    } else {
      // Previous and Next move within the reader. Back always leads to the originating feed.
      history.replaceState(history.state, '', hash)
    }
    const next = currentRoute(hash)
    route(next)
    remember(next.page)
  }
  function selectInbox(inboxId?: string) {
    const hash = '#/inbox' + (inboxId ? '/' + encodeURIComponent(inboxId) : '')
    history.replaceState(history.state, '', hash)
    const next = readRoute(hash)
    route(next)
    remember(next.page)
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
      const next = currentRoute()
      if (!next.id) remember(next.page)
      route(next)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [currentRoute])
  useEffect(() => {
    const read = createShortcutReader()
    function key(e: KeyboardEvent) {
      const inSearch = e.target === searchField.current
      const blocked =
        shortcutBlocked(e) &&
        !(
          inSearch &&
          !e.defaultPrevented &&
          !e.isComposing &&
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'k'
        )
      const action = read(e, blocked)
      if (blocked) return
      if (e.key === 'Escape' && !e.repeat) {
        if (ticket) setTicket(undefined)
        else if (drawer) show(false)
        else if (id) back()
      }
      if (
        !action &&
        !e.repeat &&
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'f'
      ) {
        const field = document.querySelector<HTMLInputElement>(
          'main .scroll:not([hidden]) [data-find-in-view]:enabled',
        )
        if (field?.getClientRects().length) {
          e.preventDefault()
          field.focus()
          field.select()
        }
      }
      if (!action) return
      e.preventDefault()
      if (action === 'workspaceSearch') find()
      else if (action === 'search' || action === 'quickTask') {
        close()
        search(action === 'quickTask' ? 'tasks' : 'commands')
      } else if (isCreateAction(action)) create(action)
      else go(action)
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
    previewRelated: (row: RecordItem) => {
      if (ticket) setTicket({ id: row.id, parent: { id: ticket.id, review: ticket.review } })
    },
    backToPreview: ticket?.parent ? () => setTicket(ticket.parent) : undefined,
    selectInbox,
    openArticle,
    searching,
    search,
    searchField,
    find,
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
