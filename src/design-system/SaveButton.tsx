import { useSaveStatus } from './useSaveStatus'
import { LoadingIndicator, MotionButton } from './primitives'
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
  const { transition } = useControlMotion()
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
      {saveStatus && <LoadingIndicator />}
      {saveStatus || label}
    </MotionButton>
  )
}
