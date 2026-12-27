import { useLayoutEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { TextArea } from '../primitives'
import { useControlMotion } from '../motion'
import { finishesEdit } from '../primitives/inlineEdit'
import './inline.css'

const Editable = motion.create(TextArea)

type InlineTextProps = {
  label: string
  value: string
  placeholder: string
  heading?: boolean
  singleLine?: boolean
  maxLength?: number
  onChange: (value: string) => void
  onCommit: () => void
}

export function InlineText({
  label,
  value,
  placeholder,
  heading,
  singleLine = heading,
  maxLength,
  onChange,
  onCommit,
}: InlineTextProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const { transition } = useControlMotion()

  // Older engines need explicit sizing when text wraps or the reading column changes width.
  useLayoutEffect(() => {
    if (CSS.supports('field-sizing: content')) return
    const field = ref.current!
    let width = 0
    const resize = () => {
      width = field.clientWidth
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 'px'
    }
    resize()
    const observer = new ResizeObserver(() => {
      if (width !== field.clientWidth) resize()
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [value, placeholder])

  return (
    <Editable
      ref={ref}
      className={heading ? 'ds-inline ds-title' : 'ds-inline'}
      rows={1}
      aria-label={label}
      aria-multiline={!singleLine}
      maxLength={heading ? 500 : maxLength}
      placeholder={placeholder}
      value={value}
      onChange={(event) => {
        const text = event.currentTarget.value
        onChange(singleLine ? text.replace(/[\r\n]+/g, ' ') : text)
      }}
      onBlur={() => onCommit()}
      onKeyDown={(event) => {
        if (finishesEdit(event.nativeEvent, singleLine)) {
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.blur()
        }
      }}
      whileHover={{ backgroundColor: 'rgba(255,255,255,0.025)' }}
      transition={transition}
    />
  )
}
