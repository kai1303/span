import { AnimatePresence } from 'motion/react'
import {
  useImperativeHandle,
  useRef,
  useId,
  useState,
  useEffect,
  useCallback,
  type ComponentProps,
  type HTMLAttributes,
  type Ref,
} from 'react'
import { Anchor, MotionButton } from './actions'
import { Layer } from './Layer'
import { useControlMotion } from '../motion'
import { KeyboardShortcut } from './KeyboardShortcut'
import './tooltip.css'

type Hint = { hint?: string; shortcut?: readonly string[] }
type Events<T> = Pick<
  HTMLAttributes<T>,
  | 'onPointerEnter'
  | 'onPointerLeave'
  | 'onPointerDown'
  | 'onKeyDown'
  | 'onFocus'
  | 'onBlur'
  | 'aria-describedby'
>

function useHint<T extends HTMLElement>(
  ref: Ref<T> | undefined,
  hint: string | undefined,
  props: Events<T>,
  shortcut?: readonly string[],
) {
  const [show, setShow] = useState(false)
  const anchor = useRef<T>(null)
  useImperativeHandle(ref, () => anchor.current!, [])
  const timer = useRef<number>(undefined)
  const id = useId()
  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setShow(false)
  }, [])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!hint) hide()
    if (!show || !hint) return
    function dismiss(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        hide()
      }
    }
    document.addEventListener('keydown', dismiss, true)
    return () => document.removeEventListener('keydown', dismiss, true)
  }, [show, hint, hide])
  const events: Events<T> = {
    'aria-describedby':
      [props['aria-describedby'], show && hint && id].filter(Boolean).join(' ') || undefined,
    onPointerEnter(e) {
      props.onPointerEnter?.(e)
      if (hint && e.pointerType !== 'touch') timer.current = window.setTimeout(() => setShow(true), 350)
    },
    onPointerLeave(e) {
      hide()
      props.onPointerLeave?.(e)
    },
    onPointerDown(e) {
      hide()
      props.onPointerDown?.(e)
    },
    onKeyDown(e) {
      if (e.key === 'Enter' || e.key === ' ') hide()
      props.onKeyDown?.(e)
    },
    onFocus(e) {
      if (hint && e.currentTarget.matches(':focus-visible')) setShow(true)
      props.onFocus?.(e)
    },
    onBlur(e) {
      hide()
      props.onBlur?.(e)
    },
  }
  const layer = (
    <AnimatePresence>
      {show && hint && (
        <Layer
          id={id}
          anchor={anchor}
          label={hint}
          close={hide}
          tooltip
          className="ds-tooltip"
          placement="tooltip"
        >
          <span>{hint}</span>
          {shortcut && <KeyboardShortcut keys={shortcut} compact />}
        </Layer>
      )}
    </AnimatePresence>
  )
  return { anchor, events, layer }
}

export function Tooltip({ hint, ref, shortcut, ...props }: ComponentProps<typeof MotionButton> & Hint) {
  const { interactive } = useControlMotion()
  const inactive = props.disabled || (props['aria-haspopup'] && props['aria-expanded'] === true)
  const { anchor, events, layer } = useHint<HTMLButtonElement>(
    ref,
    inactive ? undefined : hint,
    props,
    shortcut,
  )
  return (
    <>
      <MotionButton {...interactive} {...props} {...events} ref={anchor} />
      {layer}
    </>
  )
}

export function TooltipLink({ hint, ref, shortcut, ...props }: ComponentProps<typeof Anchor> & Hint) {
  const { anchor, events, layer } = useHint<HTMLAnchorElement>(ref, hint, props, shortcut)
  return (
    <>
      <Anchor {...props} {...events} ref={anchor} />
      {layer}
    </>
  )
}
