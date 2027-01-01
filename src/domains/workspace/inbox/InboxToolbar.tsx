import {
  CheckCheck,
  Ellipsis,
  ListFilter,
  MailOpen,
  Menu,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { Button, Dropdown, Field, Popover, Select, Toggle, Tooltip } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import type { InboxModel } from './useInbox'
import { defaults, type Filters } from './query'

type Props = {
  inbox: InboxModel
  items: RecordItem[]
  filters: Filters
  change: (patch: Partial<Filters>) => void
  show: () => void
  search: () => void
}

const fields = {
  reason: 'Notification type',
  project: 'Project',
  owner: 'Owner',
  priority: 'Task priority',
  status: 'Status',
}
const switches = {
  priorityInbox: 'Enable priority inbox',
  showSnoozed: 'Show snoozed',
  unreadFirst: 'Show unread first',
}

export function InboxToolbar({ inbox, items, filters, change, show, search }: Props) {
  const { active, unread, saving, update, rows } = inbox
  const read = active.filter((row) => !row.unread)
  const keys = Object.keys(fields) as (keyof typeof fields)[]
  const filtered = keys.filter((k) => filters[k])
  return (
    <>
      <header className="topbar line ib-toolbar">
        <Button variant="quiet" className="mobile" aria-label="Open navigation" onClick={show}>
          <Menu />
        </Button>
        <TwoToneIcon {...workspaceGlyphs.inbox} />
        <h2>Inbox</h2>
        <Dropdown
          label="Notification actions"
          className="quiet"
          trigger={<Ellipsis />}
          options={[
            {
              value: 'read',
              label: 'Mark all read',
              icon: <CheckCheck />,
              disabled: saving || !unread.length,
              shortcut: '⌥ U',
            },
            {
              value: 'dismiss',
              label: 'Dismiss all read',
              icon: <Trash2 />,
              disabled: saving || !read.length,
              shortcut: '⇧ ⌫',
            },
          ]}
          onSelect={(action) => {
            if (action === 'read') void update(unread)
            else void update(read, 'dismissed')
          }}
        />
        <div className="line end">
          <Tooltip
            variant="quiet"
            hint="Search notifications"
            aria-label="Search notifications"
            onClick={search}
          >
            <Search />
          </Tooltip>
          <Tooltip
            variant="quiet"
            hint="Show unread only"
            aria-label="Show unread only"
            aria-pressed={filters.unreadOnly}
            onClick={() => change({ unreadOnly: !filters.unreadOnly })}
          >
            <MailOpen />
          </Tooltip>
          <Popover
            label="Filter notifications"
            title="Filter"
            trigger={<ListFilter />}
            align="end"
            className={'quiet' + (filtered.length ? ' ib-active' : '')}
          >
            {() => {
              const titles = new Map(items.map((r) => [r.id, r.title]))
              const values = (key: keyof typeof fields) => {
                const options = new Map<string, string>()
                for (const { r, reason, label } of rows) {
                  if (reason === 'briefing') {
                    if (key === 'reason') options.set(reason, r.title)
                    continue
                  }
                  const value = key === 'reason' ? reason : key === 'project' ? r.projectId : r[key]
                  if (value)
                    options.set(
                      value,
                      key === 'reason'
                        ? label
                        : key === 'project' || key === 'owner'
                          ? (titles.get(value) ?? value)
                          : value,
                    )
                }
                return [
                  { value: '', label: 'All' },
                  ...Array.from(options, ([value, label]) => ({ value, label })),
                ]
              }
              return (
                <>
                  {keys.map((k) => (
                    <div className="ds-panel-row ib-filter" key={k}>
                      {fields[k]}
                      <Select
                        label={fields[k]}
                        options={values(k)}
                        value={filters[k]}
                        onChange={(value) => change({ [k]: value })}
                      />
                    </div>
                  ))}
                </>
              )
            }}
          </Popover>
          <Popover
            label="Display options"
            title="Display options"
            trigger={<SlidersHorizontal />}
            align="end"
            className="quiet"
          >
            {() => (
              <>
                {(Object.keys(switches) as (keyof typeof switches)[]).map((key) => (
                  <Field key={key} className="ds-panel-row">
                    {switches[key]}
                    <Toggle checked={filters[key]} onChange={(e) => change({ [key]: e.target.checked })} />
                  </Field>
                ))}
                <div className="ds-panel-row">
                  Ordering
                  <Select
                    label="Ordering"
                    value={filters.oldest ? 'Oldest' : 'Newest'}
                    options={['Newest', 'Oldest'].map((value) => ({ value, label: value }))}
                    onChange={(v) => change({ oldest: v === 'Oldest' })}
                  />
                </div>
                <Field className="ds-panel-row">
                  Notification sound
                  <Toggle checked={inbox.sound.enabled} onChange={inbox.sound.toggle} />
                </Field>
              </>
            )}
          </Popover>
        </div>
      </header>
      {!!filtered.length && (
        <div className="line ib-chips">
          {filtered.map((k) => (
            <Button variant="pill" key={k} onClick={() => change({ [k]: defaults[k] })}>
              <span className="clip">
                {k === 'reason'
                  ? (rows.find((r) => r.reason === filters[k])?.label ?? fields[k])
                  : k === 'owner' || k === 'project'
                    ? (items.find((i) => i.id === filters[k])?.title ?? fields[k])
                    : filters[k]}
              </span>
              <X />
            </Button>
          ))}
        </div>
      )}
    </>
  )
}
