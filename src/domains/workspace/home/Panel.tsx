import type { ReactNode } from 'react'
import { ChevronRight, Plus } from 'lucide-react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Button, Panel as Surface, Tooltip, EmptyState } from '../../../design-system/primitives'

type PanelProps = {
  title: string
  icon: keyof typeof workspaceGlyphs
  count: number
  onOpen?: () => void
  onAdd?: () => void
  action?: string
  empty: ReactNode
  children: ReactNode
}

export function Panel({ title, icon, count, onOpen, onAdd, action, empty, children }: PanelProps) {
  const label = (
    <>
      <TwoToneIcon {...workspaceGlyphs[icon]} />
      {title}
      {count > 0 && <small>{count}</small>}
      {onOpen && <ChevronRight />}
    </>
  )
  return (
    <Surface className="eh-panel" aria-label={title}>
      <div className="eh-heading line">
        {onOpen ? (
          <Button className="line" onClick={onOpen}>
            {label}
          </Button>
        ) : (
          <h2 className="line">{label}</h2>
        )}
        {onAdd && (
          <Tooltip aria-label={action} hint={action} onClick={onAdd} variant="quiet" className="end">
            <Plus />
          </Tooltip>
        )}
      </div>
      <Surface className="eh-content pane">
        {count > 0 ? (
          children
        ) : (
          <EmptyState variant="compact">
            <small>{empty}</small>
            {onAdd && (
              <Button variant="pill" onClick={onAdd}>
                <Plus />
                {action}
              </Button>
            )}
          </EmptyState>
        )}
      </Surface>
    </Surface>
  )
}

export function dayLabel(day: string, today: string) {
  return day === today
    ? 'Today'
    : new Date(day + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
