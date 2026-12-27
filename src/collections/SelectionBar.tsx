import { Pin, PinOff, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Dropdown } from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'
import { stageOptions } from '../design-system/WorkflowStatus'
import type { RecordItem } from '../workspace'
import { hasWorkflow } from './filters'

type Props = {
  rows: RecordItem[]
  clear: () => void
  update: (patch: Partial<RecordItem>) => void
  busy: boolean
  message: string
}

export function SelectionBar({ rows, clear, update, busy, message }: Props) {
  const { reveal } = useControlMotion()
  const pin = rows.some((r) => !r.pinned)
  if (!rows.length && !message) return null
  return (
    <motion.div {...reveal} className="line cr-selection" role="group" aria-label="Record actions">
      <span role="status">{message || rows.length + ' selected'}</span>
      {!!rows.length && !busy && (
        <>
          <Button variant="action" onClick={() => update({ pinned: pin })}>
            {pin ? <Pin /> : <PinOff />} {pin ? 'Pin' : 'Unpin'}
          </Button>
          {rows.every((r) => hasWorkflow(r.kind)) && (
            <Dropdown
              label="Change status"
              trigger="Status"
              className="pill"
              options={stageOptions}
              onSelect={(status) => update({ status })}
            />
          )}
        </>
      )}
      {!busy && (
        <Button variant="quiet" aria-label={rows.length ? 'Clear selection' : 'Dismiss'} onClick={clear}>
          <X />
        </Button>
      )}
    </motion.div>
  )
}
