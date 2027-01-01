import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useSpring } from 'motion/react'
import { useControlMotion } from '../motion'

const effects = [
  'relief',
  'silk',
  'drift',
  'glass',
  'facets',
  'blueprint',
  'mercury',
  'magnetic',
  'accordion',
  'constellation',
] as const
export type WelcomeEffect = (typeof effects)[number]
export function randomWelcomeEffect() {
  return effects[Math.floor(Math.random() * effects.length)]
}

const follow = { stiffness: 420, damping: 38 }

export function useWelcomeEffect() {
  const { reduced } = useControlMotion()
  const [effect] = useState(randomWelcomeEffect)
  const [started, setStarted] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const x = useSpring(0, follow)
  const y = useSpring(0, follow)
  const strength = useSpring(0, { stiffness: 180, damping: 26 })

  function followPointer(event: PointerEvent<HTMLDivElement>) {
    if (reduced || event.pointerType === 'touch') return
    const bounds = event.currentTarget.getBoundingClientRect()
    const left = event.clientX - bounds.left - bounds.width / 2
    const top = event.clientY - bounds.top - bounds.height / 2
    if (event.type === 'pointerenter') {
      setStarted(true)
      x.jump(left)
      y.jump(top)
      strength.set(1)
    } else {
      x.set(left)
      y.set(top)
    }
  }

  useEffect(() => {
    const element = canvas.current
    if (!element || reduced || !started) return
    let disposed = false
    let frame = 0
    const observer = new ResizeObserver(schedule)
    const subscriptions: (() => void)[] = []
    let paint: ((x: number, y: number, strength: number) => void) | undefined
    function schedule() {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        paint?.(x.get(), y.get(), strength.get())
      })
    }

    // Keep the static watermark if the optional artwork or canvas is unavailable.
    import('./welcomeEffects')
      .then(({ welcomeRenderer }) => welcomeRenderer(element, effect))
      .then((render) => {
        if (disposed || !render) return
        paint = render
        observer.observe(element)
        for (const value of [x, y, strength]) subscriptions.push(value.on('change', schedule))
        schedule()
      })
      .catch(() => {})
    return () => {
      disposed = true
      observer.disconnect()
      subscriptions.forEach((unsubscribe) => unsubscribe())
      cancelAnimationFrame(frame)
    }
  }, [effect, reduced, started, strength, x, y])

  const leave = () => strength.set(0)
  return {
    effect,
    canvas,
    reduced,
    events: {
      onPointerEnter: followPointer,
      onPointerMove: followPointer,
      onPointerLeave: leave,
      onPointerCancel: leave,
    },
  }
}
