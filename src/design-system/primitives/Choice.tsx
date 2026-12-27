import { useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithRef } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { CheckMark } from './controlIcons'
import './choice.css'

type Props = Omit<ComponentPropsWithRef<'input'>, 'type' | 'children'>
type Sized = Props & { controlSize?: 'regular' | 'small' }
type CheckProps = Sized & { indeterminate?: boolean; appearance?: 'square' | 'task' }

function Choice({
  kind,
  controlSize = 'regular',
  indeterminate = false,
  appearance,
  ref,
  ...props
}: CheckProps & { kind: 'radio' | 'checkbox' | 'toggle' }) {
  const input = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => input.current!, [])
  useLayoutEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate
  })
  const { reduced, transition } = useControlMotion()
  return (
    <motion.span
      tabIndex={-1}
      className={'ds-choice ds-' + kind}
      data-size={controlSize}
      data-appearance={appearance}
      whileTap={reduced || props.disabled ? undefined : { scale: 0.95 }}
      transition={transition}
    >
      <input
        {...props}
        ref={input}
        type={kind === 'radio' ? 'radio' : 'checkbox'}
        role={kind === 'toggle' ? 'switch' : props.role}
      />
      <span className="ds-mark" aria-hidden="true">
        {kind === 'checkbox' &&
          (indeterminate ? (
            <svg viewBox="0 0 6 2" fill="currentColor">
              <rect y=".25" width="6" height="1.5" />
            </svg>
          ) : (
            <CheckMark />
          ))}
      </span>
    </motion.span>
  )
}

export function Radio(props: Sized) {
  return <Choice {...props} kind="radio" />
}
export function Checkbox(props: CheckProps) {
  return <Choice {...props} kind="checkbox" />
}
export function Toggle(props: Props) {
  return <Choice {...props} kind="toggle" />
}
