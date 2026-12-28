import { useState, type RefObject } from 'react'
import {
  AlarmClock,
  Sparkles,
  CalendarClock,
  Check,
  Clock3,
  GitPullRequest,
  Mail,
  MailOpen,
  Maximize2,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import {
  Button,
  ContextMenu,
  EmptyState,
  Initials,
  type ContextTarget,
} from '../../../design-system/primitives'
import { StageIcon } from '../../../design-system/WorkflowStatus'
import type { RecordItem } from '../../../workspace'
import type { NotificationRow } from '../notifications'
import { dayLabel } from '../home/Panel'

const icons = {
  briefing: Sparkles,
  overdue: AlarmClock,
  prep: CalendarClock,
  risk: TriangleAlert,
  decision: GitPullRequest,
  today: Clock3,
  soon: Clock3,
}
export const intervals = [
  { value: 'hour', label: 'In one hour' },
  { value: 'tomorrow', label: 'Tomorrow at 9 AM' },
  { value: 'week', label: 'In one week at 9 AM' },
]
export type Action = (row: NotificationRow, action: string) => void
type Props = {
  rows: NotificationRow[]
  items: RecordItem[]
  today: string
  selected?: string
  select: (row: NotificationRow) => void
  act: Action
  empty: string
  list: RefObject<HTMLDivElement | null>
}

export function InboxList({ rows, items, today, selected, select, act, empty, list }: Props) {
  const [menu, setMenu] = useState<{ row: NotificationRow; target: ContextTarget }>()
  const titles = new Map(items.map((item) => [item.id, item.title]))
  return (
    <div className="ib-rows" ref={list} aria-label="Notifications" role="list">
      {!rows.length && <EmptyState variant="compact">{empty}</EmptyState>}
      {rows.map((row) => {
        const { r, reason, label, unread, snoozedUntil } = row
        const Icon = icons[reason]
        const owner = reason === 'briefing' ? undefined : titles.get(r.owner ?? r.people?.[0] ?? '')
        const context = reason === 'briefing' ? undefined : titles.get(r.projectId) || owner
        const when =
          reason === 'briefing' ? 'Today' : reason === 'prep' ? r.time : r.target && dayLabel(r.target, today)
        const subtitle = snoozedUntil
          ? 'Snoozed until ' +
            new Date(snoozedUntil).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })
          : [label, context].filter(Boolean).join(' · ')
        function show(target: ContextTarget) {
          setMenu({ row, target })
        }
        return (
          <div role="listitem" key={r.id}>
            <Button
              className="ib-row"
              data-inbox-id={r.id}
              data-reason={reason}
              data-unread={unread}
              aria-current={selected === r.id || undefined}
              aria-label={[
                unread && 'Unread',
                r.title,
                subtitle,
                reason === 'briefing' ? undefined : r.status,
                when,
              ]
                .filter(Boolean)
                .join(', ')}
              onClick={() => select(row)}
              onContextMenu={(e) => {
                e.preventDefault()
                show({ trigger: e.currentTarget, x: e.clientX, y: e.clientY })
              }}
              onKeyDown={(e) => {
                if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                  e.preventDefault()
                  const { left, bottom } = e.currentTarget.getBoundingClientRect()
                  show({ trigger: e.currentTarget, x: left + 32, y: bottom })
                }
              }}
            >
              <span className="ib-avatar" aria-hidden>
                {owner && <Initials name={owner} />}
                <Icon />
              </span>
              <span className="ib-copy">
                <span className="line">
                  {unread && <i />}
                  <span className="clip">{r.title}</span>
                </span>
                <small className="clip">{subtitle}</small>
              </span>
              <span className="ib-meta">
                {reason !== 'briefing' && <StageIcon stage={r.status} />}
                <small>{when}</small>
              </span>
            </Button>
          </div>
        )
      })}
      {menu && (
        <ContextMenu
          target={menu.target}
          label="Notification options"
          onClose={() => setMenu(undefined)}
          onSelect={(action) => act(menu.row, action)}
          options={[
            { value: 'open', label: 'Open full page', icon: <Maximize2 /> },
            ...(menu.row.snoozedUntil
              ? [{ value: 'wake', label: 'Unsnooze', icon: <Check /> }]
              : [
                  {
                    value: 'toggle',
                    label: menu.row.unread ? 'Mark as read' : 'Mark as unread',
                    icon: menu.row.unread ? <MailOpen /> : <Mail />,
                    shortcut: 'U',
                  },
                  {
                    value: 'snooze',
                    label: 'Snooze',
                    icon: <Clock3 />,
                    submenu: { label: 'Snooze until', options: intervals, value: '' },
                  },
                ]),
            {
              value: 'dismiss',
              label: 'Dismiss notification',
              icon: <Trash2 />,
              shortcut: '⌫',
              divider: true,
            },
          ]}
        />
      )}
    </div>
  )
}
