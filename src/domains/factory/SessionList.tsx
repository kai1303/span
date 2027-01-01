import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { animate, motion, stagger, type AnimationPlaybackControls } from 'motion/react'
import { ChevronDown, History, ListFilter, MessageSquare, Plus, Trash2 } from 'lucide-react'
import { Button, Collapse, Panel, Popover, SearchField, Tooltip, useControlMotion } from '../../design-system'
import { example } from '../workspace/repository'
import { conversationAge, conversationRows, groupedConversations, taskRows } from './conversations'
import { nextAction, planningTests, visitChatId, type Visit } from './model'
import type { HistoryActions } from '../../design-system/corner/AgentPanel'
import { useTaskHistory } from './FactoryScope'
import './session-list.css'

const pageSize = 20
const ease = [0.22, 0.76, 0.22, 1] as const
const move = { duration: 0.22, ease }

// Follow the current session across stages. Past visits and a parallel test planner
// have separate rows, even when they share a run with the current session.
function sessionKey(visit: Visit) {
  const planner = visit.index === 2 && planningTests(visit.run)
  return visit.current && !planner ? 'run:' + visit.run.id : 'visit:' + visit.id
}

function sessionLabel(visit: Visit) {
  if (!visit.current) return visit.stage.name
  if (visit.index === 2) {
    if (visit.run.stage === 'failed') return 'Check failed'
    if (visit.run.stage === 'checking' && visit.run.check === 'patch') return 'Checking patch'
    return visit.status
  }
  if (visit.index === 3) {
    if (visit.status === 'Awaiting input') return 'Needs an answer'
    if (visit.run.stage === 'verifying') return 'Checking coverage'
    return visit.status
  }
  return visit.stage.name
}

type Actions = HistoryActions & { resetContext: () => void }

export function ConversationHistory(actions: Actions) {
  const { flow } = useTaskHistory()
  const waiting = useMemo(
    () =>
      new Set(
        flow.visits.filter((visit) => visit.current && nextAction(visit.run)).map((visit) => visit.run.id),
      ).size,
    [flow.visits],
  )

  return (
    <Popover
      label="Chat history"
      title={waiting ? 'Chat history · Needs you · ' + waiting : 'Chat history'}
      trigger={
        <>
          <History aria-hidden />
          {waiting > 0 && (
            <span className="sf-history-count" aria-hidden>
              {waiting > 99 ? '99+' : waiting}
            </span>
          )}
        </>
      }
      className="quiet sf-history-trigger"
      surface="sf-history-popover"
      align="end"
    >
      {(close) => <SessionList {...actions} close={close} />}
    </Popover>
  )
}

function SessionList({
  chats,
  openChat,
  newChatTitle,
  removeChat,
  pending,
  resetContext,
  close,
}: Actions & { close: () => void }) {
  const { flow, now, show, open: openVisit, ready, error } = useTaskHistory()
  useEffect(() => {
    show(true)
    return () => show(false)
  }, [show])
  const { stopped: paused, fromMap: highlighted, highlightList: highlight } = flow
  function open(id: string) {
    const visit = flow.visits.find((v) => v.id === id)
    if (!visit) return
    close()
    resetContext()
    openVisit(visit)
  }
  function selectChat(id: string) {
    close()
    openChat(id)
  }
  const listId = useId()
  const { reduced } = useControlMotion()
  const [query, setQuery] = useState('')
  const [unread, setUnread] = useState(false)
  const [collapsed, collapse] = useState<Set<string>>(new Set())
  const [limit, setLimit] = useState(pageSize)
  const scroller = useRef<HTMLDivElement>(null)
  const nextPage = useRef<{ top: number; keyboard: boolean; before: Set<string> } | null>(null)
  const scrollMotion = useRef<AnimationPlaybackControls | null>(null)
  const nodes = useMemo(() => new Map(flow.nodes.map((node) => [node.id, node])), [flow.nodes])
  // A direct run may have no saved chat. A saved Intake and its run share one row.
  const bound = new Map<string, string>()
  if (!example) for (const visit of flow.visits) bound.set(visitChatId(visit), visit.run.id)
  const unseen = new Set(flow.nodes.filter((n) => n.unread).map((n) => n.track))
  const term = query.trim().toLowerCase()
  const other = chats.filter((chat) => {
    const runId = bound.get(chat.id)
    if (runId) {
      if (chat.unread) unseen.add(runId)
      return false
    }
    return (!unread || chat.unread) && chat.label.toLowerCase().includes(term)
  })
  const rows = (example ? conversationRows : taskRows)(flow.visits, now, query).filter(
    ({ visit }) => !unread || (example ? nodes.get(visit.id)?.unread : unseen.has(visit.run.id)),
  )
  const showing: typeof rows = []
  const sections = new Map<string, typeof rows>()
  let hasMore = false
  for (const row of rows) {
    if (showing.length === limit) {
      hasMore = true
      break
    }
    if (!sections.has(row.heading)) sections.set(row.heading, [])
    if (collapsed.has(row.heading)) continue
    sections.get(row.heading)!.push(row)
    showing.push(row)
  }
  // Measure only when rows change position, not on hover or clock ticks.
  const order = showing.map(({ visit, group }) => [group, visit.id].join(':')).join('|')
  const movement = {
    layout: reduced ? false : 'position',
    layoutDependency: order,
    transition: { duration: 0.1, layout: move },
  } as const
  const previousRows = useRef<Map<string, HTMLElement> | null>(null)
  useLayoutEffect(() => {
    const list = scroller.current
    if (!list) return
    const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-conversation]:not([inert] *)'))
    const before = previousRows.current
    previousRows.current = new Map(rows.map((row) => [row.dataset.sessionKey!, row]))
    if (reduced || !before || nextPage.current) return
    const arrivals: HTMLElement[] = []
    for (const row of rows) {
      const previous = before.get(row.dataset.sessionKey!)
      if (!previous) arrivals.push(row)
      else if (previous !== row) {
        // Keep a transferred row above both headers until its shared layout move settles.
        row.dataset.transferring = ''
        window.setTimeout(() => delete row.dataset.transferring, move.duration * 1000)
      }
    }
    if (arrivals.length) animate(arrivals, { opacity: [0, 1] }, { duration: 0.18, ease })
  }, [order, reduced])

  const stop = () => scrollMotion.current?.stop()
  useLayoutEffect(() => {
    stop()
    highlight(undefined)
    if (scroller.current) scroller.current.scrollTop = 0
    setLimit(pageSize)
    collapse(new Set())
  }, [query, unread, highlight])

  // Measure after React appends the next page. Keep existing rows and the ring stationary during insertion.
  useLayoutEffect(() => {
    const list = scroller.current
    const page = nextPage.current
    nextPage.current = null
    if (!list || !page) return
    const added = Array.from(list.querySelectorAll<HTMLButtonElement>('[data-conversation]')).filter(
      (row) => !page.before.has(row.dataset.conversation!),
    )
    if (page.keyboard) added[0]?.focus({ preventScroll: true })
    const target = Math.min(
      list.scrollHeight - list.clientHeight,
      page.top + Math.min(210, list.clientHeight * 0.46),
    )
    if (reduced || !added.length) {
      list.scrollTop = target
      return
    }
    const reveal = animate(
      added.slice(0, 9),
      { opacity: [0, 1], y: [10, 0] },
      {
        duration: 0.32,
        delay: stagger(0.038),
        ease,
      },
    )
    scrollMotion.current = animate(page.top, target, {
      duration: 0.49,
      ease,
      onUpdate: (value) => {
        list.scrollTop = value
      },
    })
    return () => {
      stop()
      reveal.cancel()
    }
  }, [limit, reduced])

  useLayoutEffect(() => () => highlight(undefined), [highlight])
  return (
    <Panel
      className="sf-sessions"
      aria-label="Agent conversations"
      data-paused={paused || undefined}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const targets = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            'input, .sf-list-scroll button:not([inert] *), .sf-list-foot button:enabled',
          ),
        )
        const index = targets.indexOf(e.target as HTMLElement)
        if (index < 0) return
        e.preventDefault()
        targets[(index + (e.key === 'ArrowDown' ? 1 : -1) + targets.length) % targets.length]?.focus()
      }}
    >
      <div className="line sf-list-head">
        <h2>Chat history</h2>
        <Tooltip
          variant="quiet"
          hint={unread ? 'Show all conversations' : 'Show unread only'}
          aria-label="Unread only"
          aria-pressed={unread}
          onClick={() => setUnread(!unread)}
        >
          <ListFilter />
        </Tooltip>
        <Tooltip variant="quiet" hint={newChatTitle} aria-label={newChatTitle} onClick={() => selectChat('')}>
          <Plus />
        </Tooltip>
      </div>
      <SearchField
        data-initial
        label="Search conversations"
        placeholder="Search tasks and chats…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && query) {
            e.preventDefault()
            e.stopPropagation()
            setQuery('')
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            if (showing.length) open(showing[0].visit.id)
            else if (other.length) selectChat(other[0].id)
          }
        }}
      />
      <motion.div
        layoutScroll
        className="sf-list-scroll"
        ref={scroller}
        onPointerDown={stop}
        onWheel={stop}
        onKeyDown={stop}
      >
        {Array.from(sections, ([heading, items]) => {
          const expanded = !collapsed.has(heading)
          return (
            <motion.div key={heading} className="sf-list-group" {...movement}>
              <Button
                className="line sf-list-disclosure"
                aria-expanded={expanded}
                onClick={() => {
                  const next = new Set(collapsed)
                  if (expanded) next.add(heading)
                  else next.delete(heading)
                  collapse(next)
                  highlight(undefined)
                }}
              >
                <ChevronDown />
                {heading}
              </Button>
              <Collapse open={expanded} className="sf-list-body">
                {groupedConversations(items).map((group) => {
                  const first = group[0].visit
                  const rows = group.map(({ visit, time }) => {
                    const { id, stage, run, caption } = visit
                    const key = example ? sessionKey(visit) : 'run:' + run.id
                    const node = nodes.get(id)!
                    const label =
                      !example && planningTests(run) ? 'Coding and test planning' : sessionLabel(visit)
                    const detail = [label, caption].filter(Boolean).join(' · ')
                    return (
                      <Tooltip
                        key={key}
                        {...movement}
                        layoutId={movement.layout ? listId + key : undefined}
                        data-session-key={key}
                        sideHint
                        hint={detail + ' · ' + run.title}
                        aria-label={node.label}
                        className="line sf-conversation"
                        data-conversation={id}
                        data-active={
                          highlighted === id ||
                          (!example && highlighted && nodes.get(highlighted)?.track === run.id) ||
                          undefined
                        }
                        data-unread={(example ? node.unread : unseen.has(run.id)) || undefined}
                        data-activity={!example && planningTests(run) ? 'working' : node.activity}
                        onPointerEnter={() => highlight(id)}
                        onPointerLeave={() => highlight(undefined)}
                        onFocus={(e) => {
                          if (e.currentTarget.matches(':focus-visible')) highlight(id)
                        }}
                        onBlur={() => highlight(undefined)}
                        onClick={() => {
                          highlight(undefined)
                          open(id)
                        }}
                      >
                        <i
                          className="sf-list-dot"
                          aria-hidden
                          style={{ color: stage.color, animationDelay: -(visit.slot % 8) * 0.3 + 's' }}
                        />
                        <span className="clip">
                          {group.length > 1 ? detail : run.title}
                          {group.length === 1 && <small className="clip">{detail}</small>}
                        </span>
                        <time dateTime={new Date(time).toISOString()}>{conversationAge(time, now)}</time>
                      </Tooltip>
                    )
                  })
                  return group.length === 1 ? (
                    rows[0]
                  ) : (
                    <div
                      key={first.run.id}
                      role="group"
                      aria-label={first.run.title}
                      className="sf-conversation-group"
                    >
                      <div className="clip">{first.run.title}</div>
                      {rows}
                    </div>
                  )
                })}
              </Collapse>
            </motion.div>
          )
        })}
        {error && !ready && <small role="status">Factory tasks are unavailable.</small>}
        {!rows.length && !other.length && (!error || ready) && (
          <small role="status">
            {query
              ? 'No matching conversations'
              : unread
                ? 'All caught up'
                : !ready
                  ? 'Loading conversations…'
                  : 'No conversations yet'}
          </small>
        )}
        {hasMore && (
          <Button
            className="sf-list-more"
            onClick={(e) => {
              nextPage.current = {
                top: scroller.current!.scrollTop,
                keyboard: e.detail === 0,
                before: new Set(showing.map(({ visit }) => visit.id)),
              }
              setLimit(limit + pageSize)
            }}
          >
            Load more
          </Button>
        )}
        {!!other.length && (
          <div className="sf-list-group" role="group" aria-label="Other chats">
            <h3>Other chats</h3>
            {other.map((chat) => (
              <Button
                key={chat.id}
                aria-label={chat.unread ? 'Unread, ' + chat.label : chat.label}
                className="line sf-conversation sf-saved-chat"
                data-unread={chat.unread || undefined}
                onClick={() => selectChat(chat.id)}
              >
                <MessageSquare size={14} aria-hidden />
                <span className="clip">{chat.label}</span>
              </Button>
            ))}
          </div>
        )}
      </motion.div>
      {removeChat && (
        <div className="line sf-list-foot">
          <Tooltip
            variant="quiet"
            aria-label="Remove current chat"
            hint="Remove current chat"
            disabled={pending}
            onClick={() => {
              close()
              removeChat()
            }}
          >
            <Trash2 />
          </Tooltip>
        </div>
      )}
    </Panel>
  )
}
