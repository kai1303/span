import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { MotionButton } from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'

type Props = { shown: boolean; close: () => void; children: ReactNode }

function Drawer({ close, children }: Omit<Props, 'shown'>) {
  const present = useIsPresent()
  const { transition, reduced } = useControlMotion()
  const closed = { opacity: 0, x: reduced ? 0 : -16 }
  return (
    <>
      <MotionButton
        className="scrim"
        aria-label="Close navigation"
        inert={!present}
        onClick={close}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={transition}
      />
      <motion.nav
        aria-label="Main navigation"
        className="shown"
        inert={!present}
        initial={closed}
        animate={{ opacity: 1, x: 0 }}
        exit={closed}
        transition={transition}
      >
        {children}
      </motion.nav>
    </>
  )
}

export function NavigationFrame({ shown, close, children }: Props) {
  const [query] = useState(() => window.matchMedia('(max-width: 840px)'))
  const [mobile, setMobile] = useState(query.matches)
  useEffect(() => {
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [query])
  if (!mobile) return <nav aria-label="Main navigation">{children}</nav>
  return (
    <AnimatePresence initial={false}>{shown && <Drawer close={close}>{children}</Drawer>}</AnimatePresence>
  )
}
