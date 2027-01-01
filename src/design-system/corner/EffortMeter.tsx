import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useControlMotion } from '../motion'
import { Button } from '../primitives'
import './effort.css'

type Option = { value: string; label: string }
type Props = {
  options: readonly Option[]
  value: string
  defaultValue?: string
  label: string
  disabled?: boolean
  onChange: (value: string) => void
}

type Drag = { id: number; start: number; left: number; width: number; moved: boolean }
const compact = { x: 5, y: 0, width: 16 }

export function EffortMeter({ options, value, defaultValue, label, disabled, onChange }: Props) {
  const { reduced } = useControlMotion()
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  // Auto and the model default are distinct overrides. Only the manual levels fill the block.
  const manual = options.filter((o) => o.value && o.value !== 'auto')
  const auto = manual.length ? options.find((o) => o.value === 'auto') : undefined
  const fallback = { value: '', label: 'Default' }
  const levels = [auto ?? fallback, ...(manual.length ? manual : options.filter((o) => o.value))]
  const max = Math.max(1, levels.length - 1)
  const current = Math.max(
    0,
    levels.findIndex((o) => o.value === (value || defaultValue)),
  )
  const [draft, setDraft] = useState<number>()
  const open = draft !== undefined && !disabled
  const selected = open ? draft : current
  const shown = open ? (levels[selected]?.label ?? label) : label
  const [bounds, setBounds] = useState(compact)
  const fill = useMotionValue(current / max)
  const percent = useTransform(fill, (n) => n * 100 + '%')
  const active = useRef(current)
  const changed = useRef(false)

  useLayoutEffect(() => {
    if (!open) {
      drag.current = null
      changed.current = false
      active.current = current
      fill.stop()
      if (fill.get() !== current / max) {
        if (reduced) fill.jump(current / max)
        else animate(fill, current / max, { duration: 0.16, ease: 'easeOut' })
      }
      setDraft(undefined)
      return
    }
    const el = root.current!
    // Keep the toolbar in place while the meter grows across the row above it.
    const actions = el.closest('.cp-actions') ?? el.parentElement!
    function measure() {
      const bar = actions.getBoundingClientRect()
      const button = el.getBoundingClientRect()
      const x = bar.left - button.left + 4
      const width = Math.max(40, bar.width - 80)
      setBounds((prev) => (prev.x === x && prev.width === width ? prev : { x, y: -38, width }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(actions)
    observer.observe(el)
    rail.current?.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [open, current, max, fill, reduced])

  function choose(n: number, dragging = false) {
    changed.current = true
    const next = Math.max(0, Math.min(max, n))
    const step = Math.round(next)
    if (step !== active.current) {
      active.current = step
      setDraft(step)
    }
    const to = (dragging ? next : step) / max
    const distance = Math.abs(fill.get() - to)
    if (reduced || dragging || distance < 0.001) fill.jump(to)
    else animate(fill, to, { duration: 0.135 + 0.19 * Math.sqrt(distance), ease: [0.28, 0, 0.18, 1] })
  }

  function finish(apply: boolean, focus = true) {
    if (!open) return
    const option = levels[active.current]
    if (apply && changed.current && option && option.value !== value) onChange(option.value)
    setDraft(undefined)
    if (focus) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }

  const applyOutside = useEffectEvent(() => finish(true, false))
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) applyOutside()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [open])

  function move(e: PointerEvent<HTMLDivElement>, end = false) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (Math.abs(e.clientX - d.start) >= 3) d.moved = true
    if (d.moved) choose(((e.clientX - d.left) * max) / d.width, !end)
    if (end) drag.current = null
  }
  // Give larger catalogs a column per level without adding another block.
  const dense = max > 4
  const width = dense ? max * 3 : compact.width
  const position = open ? bounds : { ...compact, width }
  return (
    <div
      className="cp-effort"
      ref={root}
      data-dense={dense || undefined}
      data-editing={open || undefined}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          finish(false)
        }
      }}
    >
      <Button
        ref={trigger}
        className="wa-effort"
        disabled={disabled}
        aria-label={'Reasoning effort, ' + label}
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setDraft(current)}
      >
        <span aria-hidden style={{ width }} />
      </Button>
      <span className="cp-effort-name" aria-hidden>
        {label}
      </span>
      {open && auto && (
        <Button
          className="cp-effort-default"
          aria-label={options[0].label}
          onClick={() => {
            onChange('')
            finish(false)
          }}
        >
          Default
        </Button>
      )}
      <motion.div
        className="cp-effort-meter"
        initial={false}
        animate={position}
        transition={{ duration: reduced ? 0 : open ? 0.32 : 0.3, ease: [0.24, 0.1, 0.2, 1] }}
      >
        <div
          className="cp-effort-track"
          ref={rail}
          id={id}
          role="slider"
          tabIndex={open ? 0 : -1}
          aria-hidden={!open}
          aria-label="Reasoning effort"
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={selected}
          aria-valuetext={shown}
          onPointerDown={(e) => {
            if (!open || e.button !== 0 || !e.isPrimary) return
            e.preventDefault()
            const { left, width } = e.currentTarget.getBoundingClientRect()
            drag.current = { id: e.pointerId, start: e.clientX, left, width, moved: false }
            e.currentTarget.setPointerCapture(e.pointerId)
            e.currentTarget.focus({ preventScroll: true })
            const n = ((e.clientX - left) * max) / width
            if (Math.round(n) !== active.current) choose(n)
            else changed.current = true
          }}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onLostPointerCapture={() => {
            if (drag.current) {
              drag.current = null
              choose(active.current)
            }
          }}
          onKeyDown={(e) => {
            const n = active.current
            const next: Record<string, number> = {
              ArrowLeft: n - 1,
              ArrowDown: n - 1,
              ArrowRight: n + 1,
              ArrowUp: n + 1,
              Home: 0,
              End: max,
            }
            if (e.key in next) choose(next[e.key])
            else if (e.key === 'Enter' || e.key === ' ') finish(true)
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <div className="cp-effort-dots">
            <motion.div
              style={{ width: percent }}
              data-wave={(!!manual.length && selected === max && !reduced) || undefined}
            />
          </div>
          <motion.span className="cp-effort-thumb" style={{ left: percent }} />
        </div>
        {open && <span className="cp-effort-label">{shown}</span>}
      </motion.div>
    </div>
  )
}
