import { useId, useState } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import './span-loading.css'

const duration = 1.6
const repeatDelay = 0.5

export function SpanLoading({ label, fullScreen = false }: { label: string; fullScreen?: boolean }) {
  const { reduced } = useControlMotion()
  const maskId = useId()
  // Route and data fallbacks can replace each other mid-sweep. Share the page clock.
  const [delay] = useState(() => -((performance.now() / 1000) % (duration + repeatDelay)))
  return (
    <motion.span
      className="ds-span-loading"
      data-fullscreen={fullScreen || undefined}
      data-shimmer={!reduced || undefined}
      initial={reduced ? false : { maskPosition: '100% 0%' }}
      animate={reduced ? undefined : { maskPosition: '0% 0%' }}
      transition={{ duration, delay, ease: 'linear', repeat: Infinity, repeatDelay }}
      role="status"
      aria-label={label}
    >
      <svg viewBox="0 0 360 180" aria-hidden>
        {/* Use the grayscale mark as opacity, clipping the PNG's dark background. */}
        <filter id={maskId} colorInterpolationFilters="sRGB">
          <feColorMatrix
            values="0 0 0 0 1
                     0 0 0 0 1
                     0 0 0 0 1
                     1 0 0 0 -0.1"
          />
        </filter>
        <image href="/span-1024.png" y="-90" width="360" height="360" filter={`url(#${maskId})`} />
      </svg>
    </motion.span>
  )
}
