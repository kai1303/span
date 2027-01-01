import { useReadingView } from '../../../readingView'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { ArrowLeft, Clock3, Mail, MailOpen, Maximize2, Pencil, Trash2, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Dropdown, Panel, SearchField, Switcher, Tooltip } from '../../../design-system/primitives'
import { useControlMotion } from '../../../design-system/motion'
import { TicketBody } from '../../../editor/TicketBody'
import type { Drafts } from '../../../editor/drafts'
import { identifier } from '../../../editor/identifier'
import { useInboxKeys } from './useInboxKeys'
import type { RecordItem } from '../../../workspace'
import { DailyBriefing } from '../home/DailyBriefing'
import { briefingId, type NotificationRow } from '../notifications'
import { InboxToolbar } from './InboxToolbar'
import { InboxList, intervals, type Action } from './InboxList'
import { defaults, inboxRows, snoozeTime, type Filters } from './query'
import type { InboxModel } from './useInbox'
import './inbox.css'

type Props = {
  inbox: InboxModel
  items: RecordItem[]
  today: string
  selected?: string
  select: (id?: string) => void
  enabled: boolean
  show: () => void
  showBriefing: () => void
  askGraph: (prompt: string) => void
  bell: ReactNode
  drafts: Drafts
  edit: (r: RecordItem) => void
  open: (r: RecordItem) => void
}

export function Inbox({
  inbox,
  items,
  today,
  selected,
  select,
  enabled,
  show,
  showBriefing,
  askGraph,
  bell,
  drafts,
  edit,
  open,
}: Props) {
  const [openedUnread, setOpenedUnread] = useState<string>()
  const [filters, setFilters] = useState(defaults)
  const [searching, search] = useState(false)
  const searchBox = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const { update: motionProps } = useControlMotion()
  const { visible, priority, other } = useMemo(
    () => inboxRows(inbox.rows, items, filters, selected, openedUnread === selected),
    [inbox.rows, items, filters, selected, openedUnread],
  )
  const index = visible.findIndex((row) => row.r.id === selected)
  const row = visible[index]
  const draft = row && row.reason !== 'briefing' ? drafts.forRecord(row.r) : undefined
  useReadingView({
    page: 'inbox',
    layout:
      row?.reason === 'briefing'
        ? 'Daily briefing'
        : filters.priorityInbox
          ? filters.other
            ? 'Other'
            : 'Priority'
          : 'Inbox',
    rows:
      row?.reason === 'briefing'
        ? []
        : visible.flatMap((entry) => (entry.reason === 'briefing' ? [] : [entry.r])),
    focus: draft?.item,
    filters: Object.entries(filters).flatMap(([key, value]) => {
      if (!value || key === 'other' || key === 'priorityInbox') return []
      if (value === true) return [key]
      const display = key === 'owner' || key === 'project' ? items.find((r) => r.id === value)?.title : value
      return display ? [key + ': ' + display] : []
    }),
  })

  function focusRow(id?: string) {
    const target = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-inbox-id]') ?? []).find(
      (el) => el.dataset.inboxId === id,
    )
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }
  function close() {
    select()
    requestAnimationFrame(() => focusRow(selected))
  }
  function change(patch: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...patch }))
    if (selected) select()
    list.current?.scrollTo(0, 0)
  }
  function choose(next: NotificationRow) {
    setOpenedUnread(next.unread ? next.r.id : undefined)
    select(next.r.id)
    if (next.unread) void inbox.update([next])
  }
  const act: Action = async (target, action) => {
    if (action === 'open' || action === 'edit') {
      if (target.reason === 'briefing') {
        if (action === 'open') {
          if (target.unread) void inbox.update([target])
          showBriefing()
        }
        return
      }
      if (!(await drafts.forRecord(target.r).commit())) return
      if (action === 'edit') edit(target.r)
      else {
        if (target.unread) void inbox.update([target])
        open(target.r)
      }
    } else if (action === 'toggle') {
      await inbox.update([target], target.unread ? undefined : 'unread')
    } else if (action === 'dismiss') {
      await inbox.update([target], 'dismissed')
    } else if (action === 'wake') {
      await inbox.update([target], 'unread')
    } else if (intervals.some((i) => i.value === action)) {
      await inbox.update([target], { snoozedUntil: snoozeTime(new Date(), action) })
    }
  }
  function showSearch() {
    if (selected && !list.current?.getClientRects().length) {
      select()
      requestAnimationFrame(() => searchBox.current?.focus())
    }
    search(true)
    searchBox.current?.focus()
  }
  useLayoutEffect(() => {
    if (!enabled || !selected) return
    if (detail.current && list.current && !list.current.getClientRects().length) detail.current.focus()
    else focusRow(selected)
  }, [selected, enabled])
  useEffect(() => {
    if (selected === briefingId && !inbox.briefing.missing) return
    if (enabled && selected && !row) select()
  }, [selected, row, enabled, select, inbox.briefing.missing])
  useInboxKeys({
    enabled,
    visible,
    index,
    inbox,
    showSearch,
    choose,
    close,
    act,
    snooze: () => detail.current?.querySelector<HTMLButtonElement>('.ib-snooze')?.click(),
  })
  const { unreadOnly, showSnoozed, priorityInbox } = filters
  const empty =
    !inbox.rows.length || (!inbox.active.length && !showSnoozed)
      ? 'No notifications'
      : unreadOnly && !inbox.unread.length
        ? 'No unread notifications'
        : 'No matching notifications'

  return (
    <div className="ib" data-selected={!!row}>
      <Panel className="ib-list" aria-label="Inbox">
        <InboxToolbar {...{ inbox, items, filters, change, show }} search={showSearch} />
        {searching && (
          <div className="line ib-search">
            <SearchField
              icon={<TwoToneIcon {...workspaceGlyphs.search} size={16} />}
              ref={searchBox}
              autoFocus
              label="Search inbox"
              placeholder="Search notifications…"
              value={filters.query}
              onChange={(e) => change({ query: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  search(false)
                  change({ query: '' })
                }
                if (e.key === 'Enter' && visible.length) {
                  e.preventDefault()
                  choose(visible[0])
                }
              }}
            />
            <Button
              variant="quiet"
              aria-label="Close search"
              onClick={() => {
                search(false)
                change({ query: '' })
              }}
            >
              <X />
            </Button>
          </div>
        )}
        {priorityInbox && (
          <Switcher
            fit
            className="ib-tabs"
            label="Inbox priority"
            options={['Priority', 'Other'] as const}
            value={filters.other ? 'Other' : 'Priority'}
            count={(v) => (v === 'Other' ? other : priority)}
            onChange={(v) => change({ other: v === 'Other' })}
          />
        )}
        <InboxList rows={visible} {...{ list, items, today, selected, act, empty }} select={choose} />
      </Panel>
      <div className="ib-detail" ref={detail} tabIndex={-1} role="region" aria-label="Notification details">
        <header className="line topbar ib-actions">
          {row && (
            <>
              <Tooltip variant="quiet" hint="Back to inbox" aria-label="Back to inbox" onClick={close}>
                <ArrowLeft />
              </Tooltip>
              <span className="clip">{row.reason === 'briefing' ? 'Briefing' : identifier(row.r)}</span>
              <div className="line end">
                {row.snoozedUntil ? (
                  <Button variant="quiet" onClick={() => act(row, 'wake')}>
                    Unsnooze
                  </Button>
                ) : (
                  <>
                    <Tooltip
                      variant="quiet"
                      disabled={inbox.saving}
                      aria-label={row.unread ? 'Mark as read' : 'Mark as unread'}
                      hint={row.unread ? 'Mark as read' : 'Mark as unread'}
                      shortcut={['U']}
                      onClick={() => act(row, 'toggle')}
                    >
                      {row.unread ? <MailOpen /> : <Mail />}
                    </Tooltip>
                    <Dropdown
                      className="quiet ib-snooze"
                      disabled={inbox.saving}
                      label="Snooze notification"
                      trigger={<Clock3 />}
                      options={intervals}
                      onSelect={(v) => act(row, v)}
                    />
                  </>
                )}
                <Tooltip
                  variant="quiet"
                  disabled={inbox.saving}
                  hint="Dismiss notification"
                  aria-label="Dismiss notification"
                  shortcut={['⌫']}
                  onClick={() => act(row, 'dismiss')}
                >
                  <Trash2 />
                </Tooltip>
                {row.reason !== 'briefing' && (
                  <Tooltip
                    variant="quiet"
                    hint="Edit record"
                    aria-label="Edit record"
                    onClick={() => act(row, 'edit')}
                  >
                    <Pencil />
                  </Tooltip>
                )}
                <Tooltip
                  variant="quiet"
                  hint="Open full page"
                  aria-label="Open full page"
                  onClick={() => act(row, 'open')}
                >
                  <Maximize2 />
                </Tooltip>
              </div>
            </>
          )}
        </header>
        {row?.reason === 'briefing' ? (
          <motion.div className="ib-body em-home" key={row.r.updated} {...motionProps}>
            <DailyBriefing {...{ items, today, open, askGraph }} briefing={inbox.briefing} />
          </motion.div>
        ) : row && draft ? (
          <motion.div className="ib-body" key={row.r.id} {...motionProps}>
            <TicketBody {...{ draft, items, today }} />
          </motion.div>
        ) : (
          <div className="ib-blank">
            <TwoToneIcon {...workspaceGlyphs.inbox} size={64} />
            <span>No notification selected</span>
          </div>
        )}
      </div>
      <div className="topbar ib-bell">{bell}</div>
    </div>
  )
}
