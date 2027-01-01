import { createContext, useState, type ComponentProps } from 'react'
import { SessionHeader } from './SessionAction'
import { motion } from 'motion/react'
import { Panel, useControlMotion } from '../../design-system'

const Surface = motion.create(Panel)
export const RowPin = createContext<{ id: string; pin: (id: string) => void } | null>(null)

// Each panel enters once per dataset. Keep its contents mounted for focus and inspection.
export function MetricPanel({
  heading,
  className,
  children,
  onKeyDown,
  ...props
}: Omit<ComponentProps<typeof Surface>, 'children'> & {
  heading?: React.ReactNode
  children?: React.ReactNode
}) {
  const { reduced } = useControlMotion()
  const [id, pin] = useState('')
  return (
    <Surface
      {...props}
      onKeyDown={(e) => {
        if (e.key === 'Escape') pin('')
        onKeyDown?.(e)
      }}
      className={className ? 'fm-panel ' + className : 'fm-panel'}
      initial={reduced ? false : { opacity: 0.4, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: reduced ? 0 : 0.36, ease: [0.22, 1, 0.36, 1] }}
    >
      <RowPin.Provider value={{ id, pin }}>
        {heading ? <SessionHeader heading={heading}>{children}</SessionHeader> : children}
      </RowPin.Provider>
    </Surface>
  )
}
