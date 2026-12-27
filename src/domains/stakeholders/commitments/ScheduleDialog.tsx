import { useState } from 'react'
import { DatePicker, DraftDialog } from '../../../design-system'
import type { RecordItem } from '../../../workspace'

type Props = { item: RecordItem; close: () => void; save: (item: RecordItem) => Promise<void> }
export function ScheduleDialog({ item, save, close }: Props) {
  const [target, set] = useState(item.target)
  return (
    <DraftDialog
      title={item.target ? 'Reschedule commitment' : 'Set deadline'}
      close={close}
      size="compact"
      className="ds-draft-fields"
      action="Save deadline"
      dirty={target !== item.target}
      disabled={!target || target === item.target}
      onSave={() => save({ ...item, target })}
    >
      <h2>{item.title}</h2>
      <div className="line">
        <small>Due date</small>
        <DatePicker label="Due date" value={target} min={item.start || undefined} onChange={set} required />
      </div>
    </DraftDialog>
  )
}
