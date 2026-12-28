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
  type ReactNode,
} from 'react'
import { Anchor, MotionButton } from './actions'
import { Layer } from './Layer'
import { useControlMotion } from '../motion'
import { KeyboardShortcut } from './KeyboardShortcut'
import './tooltip.css'

type Hint = { hint?: string; shortcut?: readonly string[] }
// Keep the previous preview up until the next link has been hovered intentionally.
let dismissPreview: (() => void) | undefined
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
  placement: 'tooltip' | 'tooltip-side' = 'tooltip',
  preview?: ReactNode,
) {
  const [show, setShow] = useState(false)
  const anchor = useRef<T>(null)
  useImperativeHandle(ref, () => anchor.current!, [])
  const timer = useRef<number>(undefined)
  const id = useId()
  const rich = !!preview
  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setShow(false)
  }, [])
  function open() {
    window.clearTimeout(timer.current)
    // Batch the handoff so only the incoming preview is exposed to assistive technology.
    if (rich && dismissPreview !== hide) dismissPreview?.()
    setShow(true)
  }
  function leavePreview() {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(hide, 220)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!show || !rich) return
    dismissPreview = hide
    return () => {
      if (dismissPreview === hide) dismissPreview = undefined
    }
  }, [show, rich, hide])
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
      window.clearTimeout(timer.current)
      if (!hint || show || e.pointerType === 'touch') return
      const delay = rich ? (dismissPreview ? 80 : 180) : 350
      timer.current = window.setTimeout(open, delay)
    },
    onPointerLeave(e) {
      // Allow crossing the gap to read a rich preview without dismissing it.
      if (show && rich) leavePreview()
      else hide()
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
      if (hint && e.currentTarget.matches(':focus-visible')) open()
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
          tooltip={preview ? 'preview' : true}
          className={preview ? 'ds-tooltip-preview' : 'ds-tooltip'}
          placement={placement}
        >
          {preview ? (
            <span onPointerEnter={() => window.clearTimeout(timer.current)} onPointerLeave={leavePreview}>
              {preview}
            </span>
          ) : (
            <span>{hint}</span>
          )}
          {shortcut && <KeyboardShortcut keys={shortcut} compact />}
        </Layer>
      )}
    </AnimatePresence>
  )
  return { anchor, events, layer }
}

export function Tooltip({
  hint,
  ref,
  shortcut,
  sideHint,
  ...props
}: ComponentProps<typeof MotionButton> & Hint & { sideHint?: boolean }) {
  const { interactive } = useControlMotion()
  const inactive = props.disabled || (props['aria-haspopup'] && props['aria-expanded'] === true)
  const { anchor, events, layer } = useHint<HTMLButtonElement>(
    ref,
    inactive ? undefined : hint,
    props,
    shortcut,
    sideHint ? 'tooltip-side' : 'tooltip',
  )
  return (
    <>
      <MotionButton {...interactive} {...props} {...events} ref={anchor} />
      {layer}
    </>
  )
}

export function TooltipLink({
  hint,
  ref,
  shortcut,
  preview,
  ...props
}: ComponentProps<typeof Anchor> & Hint & { preview?: ReactNode }) {
  const { anchor, events, layer } = useHint<HTMLAnchorElement>(ref, hint, props, shortcut, 'tooltip', preview)
  return (
    <>
      <Anchor {...props} {...events} ref={anchor} />
      {layer}
    </>
  )
}
