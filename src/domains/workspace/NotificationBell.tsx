import { useState } from 'react'
import {
  AlarmClock,
  Bell,
  Sparkles,
  ArrowRight,
  CalendarClock,
  CheckCheck,
  Clock3,
  GitPullRequest,
  TriangleAlert,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { Anchor, Button, EmptyState, Popover, Switcher, Tooltip } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import type { InboxModel } from './inbox/useInbox'
import { dayLabel } from './home/Panel'
import './notification-bell.css'

type Props = {
  showBriefing: () => void
  inbox: InboxModel
  today: string
  open: (item: RecordItem) => void
}

const icons = {
  briefing: Sparkles,
  overdue: AlarmClock,
  prep: CalendarClock,
  risk: TriangleAlert,
  decision: GitPullRequest,
  today: Clock3,
  soon: Clock3,
}

export function NotificationBell({ inbox, today, open, showBriefing }: Props) {
  const { active: rows, unread, saving, update, sound } = inbox
  const [filter, select] = useState<'All' | 'Unread'>('All')
  const visible = filter === 'All' ? rows : unread
  return (
    <Popover
      label="Notifications"
      title="Notifications"
      valueLabel={unread.length + ' unread'}
      className="quiet wn-bell"
      surface="wn-panel"
      align="end"
      trigger={
        <>
          <Bell aria-hidden />
          {unread.length > 0 && <span aria-hidden>{unread.length > 99 ? '99+' : unread.length}</span>}
        </>
      }
    >
      {(close) => (
        <>
          <div className="line wn-heading">
            <strong>Notifications</strong>
            <Tooltip
              variant="quiet"
              hint={sound.enabled ? 'Mute notification sound' : 'Enable notification sound'}
              aria-label="Notification sound"
              aria-pressed={sound.enabled}
              onClick={sound.toggle}
            >
              {sound.enabled ? <Volume2 /> : <VolumeX />}
            </Tooltip>
            <Button
              variant="quiet"
              className="end"
              aria-disabled={!unread.length || saving}
              onClick={() => {
                if (unread.length && !saving) void update(unread)
              }}
            >
              <CheckCheck aria-hidden />
              {saving ? 'Saving…' : 'Mark all read'}
            </Button>
          </div>
          <Switcher
            fit
            label="Filter notifications"
            options={['All', 'Unread'] as const}
            count={(option) => (option === 'Unread' ? unread.length : undefined)}
            value={filter}
            onChange={select}
          />
          <div className="wn-list" role="tabpanel" aria-label={filter + ' notifications'}>
            {visible.length === 0 && (
              <EmptyState variant="compact">
                {rows.length ? 'No unread notifications' : 'No notifications right now'}
              </EmptyState>
            )}
            {visible.map((row) => {
              const { r, label, reason, unread } = row
              const Icon = icons[reason]
              const when =
                reason === 'briefing'
                  ? undefined
                  : reason === 'prep'
                    ? r.time
                    : r.target && reason !== 'today' && dayLabel(r.target, today)
              const detail = [label, when].filter(Boolean).join(' · ')
              return (
                <Button
                  key={r.id}
                  className="wn-row"
                  data-reason={reason}
                  data-unread={unread}
                  aria-label={[unread && 'Unread', r.title, detail].filter(Boolean).join(', ')}
                  onClick={() => {
                    close()
                    if (reason === 'briefing') showBriefing()
                    else open(r)
                    if (unread) void update([row])
                  }}
                >
                  <Icon aria-hidden />
                  <span>
                    {r.title}
                    <small>{detail}</small>
                  </span>
                </Button>
              )
            })}
          </div>
          <Anchor href="#/inbox" className="line wn-open" onClick={() => close()}>
            Open Inbox <ArrowRight aria-hidden />
          </Anchor>
        </>
      )}
    </Popover>
  )
}
