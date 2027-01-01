import { useCallback, useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Copy, Focus, Maximize } from 'lucide-react'
import { ContextMenu, toast, type ContextTarget, type MenuOption } from './primitives'

export type NodeAction = Pick<MenuOption, 'label' | 'icon' | 'divider'> & {
  run: () => void
}
type Target = ContextTarget &
  (
    | { kind: 'node'; id: string; clearFocus: boolean }
    | { kind: 'group'; group: string; label?: string; clearFocus: boolean }
    | { kind: 'canvas' }
  )
type GroupMenu = {
  focus: (group: string, label?: string) => void
  actions?: (group: string, label?: string) => NodeAction[]
}

async function copyName(name: string) {
  try {
    await navigator.clipboard.writeText(name)
    toast.success('Name copied')
  } catch {
    toast.error('Clipboard unavailable')
  }
}

// The dot and its optional label share a single keyboard focus target.
export function useNodeMenu(
  nodes: readonly { id: string; label: string; group: string; branch: string }[],
  selected: string | undefined,
  focus: ((id: string) => void) | undefined,
  actions?: (id: string) => NodeAction[],
  groups?: GroupMenu,
  canvasActions?: NodeAction[],
) {
  const [target, setTarget] = useState<Target>()
  const close = useCallback(() => setTarget(undefined), [])
  const node = target?.kind === 'node' ? nodes.find((n) => n.id === target.id) : undefined
  const section =
    target?.kind === 'group' &&
    groups &&
    nodes.some((n) => n.group === target.group && (target.label === undefined || n.branch === target.label))
      ? target
      : undefined
  const canvas = target?.kind === 'canvas' && !!canvasActions?.length
  useEffect(() => {
    if (target && !node && !section && !canvas) close()
  }, [target, node, section, canvas, close])

  function open(event: MouseEvent<SVGSVGElement> | KeyboardEvent<SVGSVGElement>) {
    if ('key' in event && event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    const hit = (event.target as Element).closest<SVGGElement>(
      '[data-node], [data-ring-label], [data-ring-group]',
    )
    if (!hit) {
      if (!canvasActions?.length || !('clientX' in event)) return
      event.preventDefault()
      event.stopPropagation()
      setTarget({ kind: 'canvas', trigger: event.currentTarget, x: event.clientX, y: event.clientY })
      return
    }
    const id = hit.dataset.node ?? hit.dataset.ringLabel
    const { ringGroup: group, ringBranch: label } = hit.dataset
    const trigger = id
      ? event.currentTarget.querySelector<SVGGElement>(`[data-node="${CSS.escape(id)}"]`)
      : hit
    const choice = id
      ? { kind: 'node' as const, id, clearFocus: id === selected }
      : groups && group
        ? { kind: 'group' as const, group, label, clearFocus: hit.getAttribute('aria-pressed') === 'true' }
        : undefined
    if (!trigger || !choice) return
    event.preventDefault()
    event.stopPropagation()
    const bounds = trigger.getBoundingClientRect()
    const pointer = 'clientX' in event && (event.clientX || event.clientY)
    setTarget({
      ...choice,
      trigger,
      x: pointer ? event.clientX : bounds.right,
      y: pointer ? event.clientY : bounds.top + bounds.height / 2,
    })
  }

  const handlers = { onContextMenu: open, onKeyDown: open }
  function renderMenu(target: Target, options: NodeAction[], heading?: string) {
    return (
      <ContextMenu
        key={node?.id ?? JSON.stringify([section?.group, section?.label])}
        target={target}
        label={heading ? 'Actions for ' + heading : 'Graph actions'}
        heading={heading}
        options={options.map((option) => ({ ...option, value: option.label }))}
        onSelect={(label) => options.find((option) => option.label === label)?.run()}
        onClose={close}
      />
    )
  }
  if (target?.kind === 'canvas') return { handlers, menu: canvas && renderMenu(target, canvasActions) }
  const name = node?.label ?? section?.label ?? section?.group
  if (!target || !name) return { handlers }
  // An outside click can dismiss the corner preview and clear focus before the menu receives it.
  const { clearFocus } = target
  const kind = node ? 'node' : section?.label ? 'branch' : 'domain'
  const options: NodeAction[] = []
  if (section || focus) {
    options.push({
      label: clearFocus ? 'Clear focus' : 'Focus on ' + kind,
      icon: clearFocus ? <Maximize /> : <Focus />,
      run: () => {
        if (section) groups?.focus(section.group, section.label)
        else if (node && clearFocus === (node.id === selected)) focus?.(node.id)
      },
    })
  }
  options.push(
    ...((section ? groups?.actions?.(section.group, section.label) : node && actions?.(node.id)) ?? []),
  )
  options.push({
    label: 'Copy name',
    icon: <Copy />,
    divider: options.length > 0,
    run: () => copyName(name),
  })
  return { handlers, menu: renderMenu(target, options, name), id: node?.id }
}
