import { useDraftHeader } from './useDraftHeader'
import { PublishButton } from '../domains/workspace/Publish'
import { ChevronLeft, Copy, Ellipsis, GitBranch, Link2, Menu, PanelRight, Pencil } from 'lucide-react'
import { Button, Dropdown, Tooltip, FavoriteButton, toast } from '../design-system/primitives'
import type { Draft } from './drafts'
import { identifier } from './identifier'

type Props = {
  draft: Draft
  back: () => void
  show: () => void
  edit: () => void
  expanded: boolean
  toggle: () => void
}
export function DetailBar({ draft, back, show, edit, expanded, toggle }: Props) {
  const { item, update } = draft
  const header = useDraftHeader(draft)
  const code = identifier(item)
  const copy = async (action: string) => {
    const slug = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 55)
      .replace(/^-|-$/g, '')
    const value =
      action === 'url'
        ? location.href
        : action === 'id'
          ? item.id
          : [code.toLowerCase(), slug].filter(Boolean).join('-')
    try {
      await navigator.clipboard.writeText(value)
      toast.success(action === 'url' ? 'Link copied' : action === 'id' ? 'ID copied' : 'Branch name copied')
    } catch {
      toast.error('Clipboard unavailable')
    }
  }
  const actions = [
    { value: 'url', label: 'Copy link', icon: <Link2 /> },
    { value: 'id', label: 'Copy ID', icon: <Copy /> },
    { value: 'branch', label: 'Copy branch name', icon: <GitBranch /> },
  ]
  return (
    <header className="topbar ed-bar">
      <Button variant="quiet" className="mobile" aria-label="Open navigation" onClick={show}>
        <Menu />
      </Button>
      <Tooltip variant="quiet" aria-label="Back" hint="Back (Esc)" onClick={back}>
        <ChevronLeft />
      </Tooltip>
      <span className="ed-code" title={item.id}>
        {code}
      </span>
      <span className="clip">{header.title}</span>
      <FavoriteButton pressed={!!item.pinned} onChange={(pinned) => update({ pinned })} />
      <Dropdown
        className="quiet"
        label="Record actions"
        trigger={<Ellipsis />}
        options={[{ value: 'edit', label: 'Edit', icon: <Pencil /> }, ...actions]}
        onSelect={(action) => (action === 'edit' ? edit() : void copy(action))}
      />
      <div className="line end">
        <PublishButton item={item} commit={draft.commit} />
        <small className="ed-save" role="status">
          {header.status}
        </small>
        {actions.map((a) => (
          <Tooltip
            key={a.value}
            className="ed-copy"
            variant="quiet"
            hint={a.label}
            aria-label={a.label}
            onClick={() => void copy(a.value)}
          >
            {a.icon}
          </Tooltip>
        ))}
        <Tooltip
          variant="quiet"
          aria-label="Toggle properties"
          aria-expanded={expanded}
          hint="Toggle properties"
          onClick={toggle}
        >
          <PanelRight />
        </Tooltip>
      </div>
    </header>
  )
}
