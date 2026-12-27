import { useId, useLayoutEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { twoDigits, wheelIndex } from '../timeValues'

type Props = {
  label: string
  choices: number[]
  value: number
  initial?: boolean
  onChange: (value: number) => void
}

export function TimeWheel({ label, choices, value, initial, onChange }: Props) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const fromScroll = useRef<number | null>(null)
  const selected = choices.indexOf(value)
  const { reduced, transition } = useControlMotion()
  // A top-layer popover has no dimensions until showPopover runs. Recenter on
  // first layout and breakpoint changes, leaving native scroll momentum alone.
  useLayoutEffect(() => {
    const el = list.current!
    const align = () => {
      const height = el.clientHeight / 5
      if (height) el.scrollTop = selected * height
    }
    if (fromScroll.current !== selected) align()
    fromScroll.current = null
    let size = el.clientHeight
    const observer = new ResizeObserver(() => {
      if (el.clientHeight !== size) {
        size = el.clientHeight
        align()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [selected, choices.length])

  return (
    <div
      className="ds-time-wheel"
      ref={list}
      role="listbox"
      aria-label={label}
      aria-activedescendant={id + '-' + value}
      tabIndex={0}
      data-initial={initial || undefined}
      onScroll={(event) => {
        const el = event.currentTarget
        if (!el.clientHeight) return
        const index = Math.round(el.scrollTop / (el.clientHeight / 5))
        if (index === selected || choices[index] === undefined) return
        fromScroll.current = index
        onChange(choices[index])
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          const other =
            e.key === 'ArrowLeft'
              ? e.currentTarget.previousElementSibling
              : e.currentTarget.nextElementSibling
          if (other instanceof HTMLElement) other.focus({ preventScroll: true })
          return
        }
        const next = wheelIndex(e.key, selected, choices.length)
        if (next === null) return
        e.preventDefault()
        onChange(choices[next])
      }}
    >
      {choices.map((n) => (
        <motion.div
          key={n}
          id={id + '-' + n}
          role="option"
          tabIndex={-1}
          aria-selected={n === value}
          initial={false}
          animate={{ opacity: n === value ? 1 : 0.72 }}
          transition={transition}
          whileHover={{ opacity: 1 }}
          whileTap={reduced ? undefined : { scale: 0.97 }}
          onClick={() => {
            list.current?.focus({ preventScroll: true })
            onChange(n)
          }}
        >
          {twoDigits(n)}
        </motion.div>
      ))}
    </div>
  )
}
