import { PublishButton } from '../domains/workspace/Publish'
import { CalendarDays, Edit3, ListPlus, Star, Trash2 } from 'lucide-react'
import {
  Anchor,
  MenuList,
  MotionButton,
  Popover,
  Tooltip,
  FavoriteButton,
  toast,
} from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'
import { IssueIcon } from '../design-system/detail/IssueIcon'
import { TaskIcon } from '../design-system/TaskIcon'
import { identifier } from './identifier'
import { useDraftHeader } from './useDraftHeader'
import type { Draft } from './drafts'

type Props = {
  draft: Draft
  show: () => void
  edit: () => void
  add: () => void
  back: () => void
  due: () => void
  project?: () => void
  remove: () => void
}
export function IssueHeader({ draft, show, edit, back, add, due, remove, project }: Props) {
  const { item, update } = draft
  const header = useDraftHeader(draft)
  const { interactive } = useControlMotion()
  const code = identifier(item)
  const toggle = () => update({ pinned: !item.pinned })
  const copyActions = [
    { value: 'url', label: 'Copy issue URL' },
    { value: 'id', label: 'Copy issue ID' },
    { value: 'branch', label: 'Copy branch name' },
  ] as const
  async function copy(key: string) {
    const slug = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 55)
      .replace(/^-|-$/g, '')
    const text =
      key === 'url'
        ? location.href
        : key === 'id'
          ? code
          : [code.toLowerCase(), slug].filter(Boolean).join('-')
    try {
      await navigator.clipboard.writeText(text)
      toast.success(key === 'url' ? 'Link copied' : key === 'id' ? 'ID copied' : 'Branch name copied')
    } catch {
      toast.error('Clipboard unavailable')
    }
  }
  const actions = [
    { value: 'edit', label: 'Edit issue', icon: <Edit3 />, run: edit },
    ...(project ? [{ value: 'project', label: 'Open project', run: project }] : []),
    { value: 'due', label: 'Due date', icon: <CalendarDays />, run: due },
    { value: 'child', label: 'Add sub-issue', icon: <ListPlus />, run: add },
    ...copyActions.map((a) => ({ ...a, icon: <IssueIcon name={a.value} />, run: () => void copy(a.value) })),
    { value: 'favorite', label: item.pinned ? 'Unfavorite' : 'Favorite', icon: <Star />, run: toggle },
    {
      value: 'watch',
      label: item.watching === false ? 'Subscribe' : 'Unsubscribe',
      run: () => update({ watching: item.watching === false }),
    },
    { value: 'delete', label: 'Delete', divider: true, icon: <Trash2 />, run: remove },
  ]
  return (
    <header className="it-header">
      <MotionButton {...interactive} className="it-icon mobile" aria-label="Open navigation" onClick={show}>
        <IssueIcon name="menu" />
      </MotionButton>
      <div className="it-path">
        <Anchor href="#/home">
          <IssueIcon name="team" />
          Span
        </Anchor>
        <span>›</span>
        <Anchor href="#/tasks">Issues</Anchor>
        <span>›</span>
      </div>
      <Tooltip {...interactive} className="it-code" hint="Back (Esc)" aria-label="Back" onClick={back}>
        <span>{code}</span>
        <span className="clip">{header.title}</span>
      </Tooltip>
      <FavoriteButton pressed={!!item.pinned} className="it-icon" onChange={(pinned) => update({ pinned })} />
      <Popover
        className="it-icon"
        label="Issue options"
        kind="listbox"
        trigger={<TaskIcon name="more" />}
        surface="ds-single"
      >
        {(close) => (
          <MenuList
            mode="single"
            label="Issue options"
            placeholder="Filter…"
            selected={[]}
            options={actions}
            choose={(value) => {
              close()
              actions.find((a) => a.value === value)?.run()
            }}
          />
        )}
      </Popover>
      <div className="it-copy">
        <PublishButton item={item} commit={draft.commit} />
        <small role="status">{header.status}</small>
        {copyActions.map((a) => (
          <Tooltip
            key={a.value}
            {...interactive}
            className="it-icon"
            hint={a.label}
            aria-label={a.label}
            onClick={() => void copy(a.value)}
          >
            <IssueIcon name={a.value} />
          </Tooltip>
        ))}
      </div>
    </header>
  )
}
