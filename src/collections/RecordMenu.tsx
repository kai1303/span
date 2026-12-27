import { useLayoutEffect } from 'react'
import { ArrowUpRight, CircleDot, Eye, Link2, Pencil, Pin, PinOff } from 'lucide-react'
import { ContextMenu, type MenuOption } from '../design-system/primitives'
import { stageOptions } from '../design-system/WorkflowStatus'
import { hasWorkflow } from './filters'
import type { Stage } from '../workspace'
import type { MenuTarget } from './useRecordRows'

type Action = 'open' | 'preview' | 'edit' | 'copy' | 'pin'
type Props = {
  target: MenuTarget
  dismiss: () => void
  action: (value: Action | Stage) => void
}

export function RecordMenu({ target, dismiss, action }: Props) {
  const { item, trigger } = target
  const options: MenuOption<Action | Stage | 'status'>[] = [
    { value: 'open', label: 'Open full page', icon: <ArrowUpRight />, shortcut: '↵' },
    { value: 'preview', label: 'Preview', icon: <Eye />, shortcut: 'Space' },
    { value: 'edit', label: 'Edit', icon: <Pencil />, divider: true },
    { value: 'copy', label: 'Copy link', icon: <Link2 /> },
    { value: 'pin', label: item.pinned ? 'Unpin' : 'Pin', icon: item.pinned ? <PinOff /> : <Pin /> },
  ]
  if (hasWorkflow(item.kind))
    options.push({
      value: 'status',
      label: 'Change status…',
      icon: <CircleDot />,
      shortcut: 'S',
      submenu: { label: 'Status', options: stageOptions, value: item.status },
    })

  useLayoutEffect(() => {
    if (!trigger.getClientRects().length || trigger.closest('[inert], [hidden]')) dismiss()
  })

  return (
    <ContextMenu
      target={target}
      label={'Actions for ' + item.title}
      options={options}
      onClose={dismiss}
      onSelect={(value) => {
        if (value !== 'status') action(value)
      }}
    />
  )
}
