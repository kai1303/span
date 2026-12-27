import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence } from 'motion/react'
import { useControlMotion } from '../motion'
import { Tooltip } from './Tooltip'
import { Layer } from './Layer'
export { Layer } from './Layer'

type Props = {
  label: string
  trigger: ReactNode
  valueLabel?: string
  title?: string
  invalid?: boolean
  disabled?: boolean
  className?: string
  surface?: string
  align?: 'start' | 'end'
  kind?: 'dialog' | 'menu' | 'listbox'
  children: (close: () => void) => ReactNode
}
export function Popover({
  label,
  trigger,
  valueLabel,
  title,
  invalid,
  disabled,
  className = 'ds-trigger',
  surface = 'ds-panel',
  kind = 'dialog',
  align,
  children,
}: Props) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const id = useId()
  const { interactive } = useControlMotion()
  const close = useCallback((restore = true) => {
    setOpen(false)
    if (restore) anchor.current?.focus({ preventScroll: true })
  }, [])
  return (
    <>
      <Tooltip
        {...interactive}
        ref={anchor}
        aria-haspopup={kind}
        hint={title}
        aria-invalid={invalid || undefined}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        className={className}
        aria-label={valueLabel && valueLabel !== label ? label + ', ' + valueLabel : label}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
          }
          if (e.key === 'Escape' && open) {
            e.preventDefault()
            close()
          }
        }}
      >
        {trigger}
      </Tooltip>
      <AnimatePresence>
        {open && (
          <Layer
            id={id}
            label={label}
            placement={align}
            className={surface}
            dialog={kind === 'dialog'}
            anchor={anchor}
            close={close}
          >
            {children(close)}
          </Layer>
        )}
      </AnimatePresence>
    </>
  )
}
