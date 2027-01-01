import { useCallback, useId, useMemo } from 'react'
import { Layer } from './Popover'
import { MenuList, type MenuOption } from './Menus'
import type { Point } from '../placement'

export type ContextTarget = Point & { trigger: HTMLElement | SVGElement }
type Props<T extends string> = {
  target: ContextTarget
  label: string
  heading?: string
  options: readonly MenuOption<T>[]
  onSelect: (value: T) => void
  onClose: () => void
}

// Callers own the right-click/Shift+F10 trigger, so one menu can serve an entire list.
export function ContextMenu<T extends string>({
  target,
  label,
  heading,
  options,
  onSelect,
  onClose,
}: Props<T>) {
  const id = useId()
  const anchor = useMemo(() => ({ current: target.trigger }), [target.trigger])
  const close = useCallback(
    (restore = true) => {
      onClose()
      if (restore) target.trigger.focus({ preventScroll: true })
    },
    [target.trigger, onClose],
  )
  return (
    <Layer id={id} anchor={anchor} placement={target} className="ds-context" label={label} close={close}>
      {heading && <div className="ds-context-heading clip">{heading}</div>}
      <MenuList
        mode="menu"
        label={label}
        options={options}
        selected={[]}
        choose={(value) => {
          close()
          onSelect(value)
        }}
      />
    </Layer>
  )
}
