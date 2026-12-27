import { useSaveStatus } from './useSaveStatus'
import { MotionButton } from './primitives'
import { motion } from 'motion/react'
import { LoaderCircle } from 'lucide-react'
import { useControlMotion } from './motion'

export function SaveButton({
  pending,
  disabled,
  form,
  label = 'Save update',
}: {
  form?: string
  pending: boolean
  disabled?: boolean
  label?: string
}) {
  const { reduced, transition } = useControlMotion()
  const saveStatus = useSaveStatus(pending)
  return (
    <MotionButton
      type="submit"
      form={form}
      aria-keyshortcuts={form ? 'Meta+Enter Control+Enter' : undefined}
      variant="primary"
      disabled={disabled || pending}
      aria-busy={pending}
      whileFocus={{ filter: 'brightness(1.12)' }}
      whileHover={{ filter: 'brightness(1.12)' }}
      whileTap={{ opacity: 0.8 }}
      transition={transition}
    >
      {saveStatus && (
        <motion.span
          style={{ display: 'flex' }}
          aria-hidden
          animate={reduced ? undefined : { rotate: 360 }}
          transition={{ duration: 0.85, ease: 'linear', repeat: reduced ? 0 : Infinity }}
        >
          <LoaderCircle />
        </motion.span>
      )}
      {saveStatus || label}
    </MotionButton>
  )
}
