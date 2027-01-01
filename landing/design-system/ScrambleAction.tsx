import { useState, type FocusEvent, type ReactNode } from 'react'
import { motion, useAnimate } from 'motion/react'
import { MotionButton } from '../../src/design-system/primitives/actions'
import { useControlMotion } from '../../src/design-system/motion'

const glyphs = '7x0+3a9c2/5z8b4='

type Props = {
  label: string
  className?: string
  leading?: ReactNode
  trailing?: ReactNode
} & ({ href: string } | { onClick: () => void; pressed?: boolean })

export function ScrambleAction(props: Props) {
  const { label, className, leading, trailing } = props
  const { interactive, reduced } = useControlMotion()
  const [scope, animate] = useAnimate<HTMLSpanElement>()
  const [tick, setTick] = useState<{ label: string; frame: number } | null>(null)

  function scramble() {
    if (reduced || tick) return
    animate(0, 14, {
      duration: 0.62,
      ease: 'linear',
      onUpdate: (value) => {
        const frame = Math.floor(value)
        setTick((previous) => (previous?.frame === frame ? previous : { label, frame }))
      },
      onComplete: () => setTick(null),
    })
  }

  const shared = {
    ...interactive,
    className,
    'aria-label': label,
    onHoverStart: scramble,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.matches(':focus-visible')) scramble()
    },
  }

  // When a step advances, show the new label immediately, even mid-scramble.
  const frame = !reduced && tick?.label === label ? tick.frame : null
  const content = (
    <>
      {leading}
      <span className="scramble-label" ref={scope} aria-hidden="true">
        {Array.from(label, (char, i) => {
          if (char === ' ') return char
          // Keep the original letters in flow and pace longer labels to the same duration.
          const changing = frame !== null && frame < 3 + (10 * i) / Math.max(1, label.length - 1)
          const glyph = changing ? glyphs[(i * 7 + frame * 3) % glyphs.length] : undefined
          return (
            <span key={i} data-glyph={glyph}>
              {char}
            </span>
          )
        })}
      </span>
      {trailing}
    </>
  )

  return 'href' in props ? (
    <motion.a {...shared} href={props.href}>
      {content}
    </motion.a>
  ) : (
    <MotionButton {...shared} onClick={props.onClick} aria-pressed={props.pressed}>
      {content}
    </MotionButton>
  )
}
