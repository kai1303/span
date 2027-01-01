import { OctagonAlert, SignalHigh, SignalLow, SignalMedium } from 'lucide-react'
import type { RecordItem } from '../workspace'
import { Select, type MenuOption } from './primitives'
import { TaskIcon } from './TaskIcon'

type Priority = NonNullable<RecordItem['priority']> | ''

export const priorityOptions: MenuOption<Priority>[] = [
  { value: '', label: 'No priority', icon: <TaskIcon name="priority" />, shortcut: '0' },
  { value: 'Urgent', label: 'Urgent', icon: <OctagonAlert color="var(--negative)" />, shortcut: '1' },
  { value: 'High', label: 'High', icon: <SignalHigh color="var(--priority-high)" />, shortcut: '2' },
  { value: 'Medium', label: 'Medium', icon: <SignalMedium color="var(--priority-medium)" />, shortcut: '3' },
  { value: 'Low', label: 'Low', icon: <SignalLow color="var(--priority-low)" />, shortcut: '4' },
]

export function rowPriority(item: RecordItem, change?: (item: RecordItem) => void, disabled?: boolean) {
  const option = priorityOptions.find(({ value }) => value === item.priority) ?? priorityOptions[0]
  const description = option.value ? option.label + ' priority' : option.label
  return {
    description,
    icon: change ? (
      <Select
        className="row-priority"
        label={'Priority for ' + item.title}
        title={'Change priority · ' + description}
        placeholder="Change priority…"
        triggerLabel=""
        options={priorityOptions}
        value={option.value}
        disabled={disabled}
        onChange={(priority) => change({ ...item, priority: priority || undefined })}
      />
    ) : (
      <span className="row-priority" title={description} aria-hidden>
        {option.icon}
      </span>
    ),
  }
}
