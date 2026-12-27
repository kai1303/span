import type { ReactNode } from 'react'
import { MenuList, Popover } from '../design-system/primitives'

// Keep the legacy Controls exports on the same focus, positioning and dismissal path.
export function Popup({
  label,
  trigger,
  children,
  className = 'pill icon',
}: {
  label: string
  trigger: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <Popover label={label} title={label} trigger={trigger} className={className} surface="ds-menu">
      {(close) => (
        <div className="ds-menu-list" onClick={() => close()}>
          {children}
        </div>
      )}
    </Popover>
  )
}

export function Options<T extends string>({
  name,
  options,
  current,
  choose,
  trigger,
}: {
  name: string
  options: readonly T[]
  current: T
  choose: (s: T) => void
  trigger: ReactNode
}) {
  return (
    <Popover
      kind="listbox"
      label={name}
      valueLabel={current}
      trigger={trigger}
      className="pill icon"
      surface="ds-single"
    >
      {(close) => (
        <MenuList
          label={name}
          mode="single"
          selected={[current]}
          options={options.map((value) => ({ value, label: value }))}
          choose={(value) => {
            close()
            choose(value)
          }}
        />
      )}
    </Popover>
  )
}
