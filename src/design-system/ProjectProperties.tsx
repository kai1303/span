import {
  CircleDashed,
  Ellipsis,
  SignalHigh,
  SignalMedium,
  SignalLow,
  OctagonAlert,
  Tag,
  Workflow,
  CalendarArrowUp,
  CalendarFold,
  UserRound,
  TriangleAlert,
  Target,
} from 'lucide-react'
import { Popover, Select, MultiSelect, DatePicker, Initials } from './primitives'
import { stageOptions } from './WorkflowStatus'
import type { RecordItem } from '../workspace'
import { ProjectIcon } from './ProjectIcon'

type Props = { item: RecordItem; items: RecordItem[]; update: (p: Partial<RecordItem>) => void }
const priorityIcons = { Urgent: OctagonAlert, High: SignalHigh, Medium: SignalMedium, Low: SignalLow }
export const priorities = [
  { value: '', label: 'No priority', icon: <Ellipsis />, shortcut: '0' },
  ...Object.entries(priorityIcons).map(([value, Icon], index) => ({
    value,
    label: value,
    icon: <Icon />,
    shortcut: String(index + 1),
  })),
]
export function ProjectOptions({ item, items, update }: Props) {
  return (
    <Popover label="More project properties" className="quiet pc-more" trigger={<Ellipsis />} align="end">
      {() => (
        <>
          <div className="ds-panel-row">
            Objective
            <Select<string>
              label="Objective"
              value={item.objectiveId ?? ''}
              onChange={(v) => update({ objectiveId: v || undefined })}
              options={[
                { label: 'No objective', value: '', icon: <Target /> },
                ...items.filter((i) => i.kind === 'objective').map((i) => ({ label: i.title, value: i.id })),
              ]}
            />
          </div>
          <div className="ds-panel-row">
            Lead assessment
            <Select<string>
              label="Lead assessment"
              value={item.health ?? ''}
              onChange={(v) => update({ health: v || undefined })}
              options={[
                { label: 'Automatic', value: '', icon: <CircleDashed /> },
                ...['At risk', 'Off track'].map((label) => ({
                  label,
                  value: label,
                  icon: <TriangleAlert />,
                })),
              ]}
            />
          </div>
        </>
      )}
    </Popover>
  )
}
export function ProjectProperties({
  item,
  items,
  update,
  dependencies,
  link,
}: Props & { dependencies: string[]; link?: (ids: string[]) => void }) {
  const people = items
    .filter((i) => ['person', 'stakeholder'].includes(i.kind))
    .map((i) => ({ value: i.id, label: i.title, icon: <Initials name={i.title} /> }))
  const labels = [
    ...new Set([
      ...(item.labels ?? []),
      ...items.filter((i) => i.kind === 'project').flatMap((i) => i.labels ?? []),
    ]),
  ]
  const projects = items
    .filter((i) => i.kind === 'project' && i.id !== item.id)
    .map((p) => ({ value: p.id, label: p.title, icon: <ProjectIcon item={p} /> }))
  return (
    <div className="line pc-fields">
      <Select<RecordItem['status']>
        label="Status"
        value={item.status}
        options={stageOptions}
        onChange={(status) => update({ status })}
      />
      <Select<string>
        label="Priority"
        value={item.priority ?? ''}
        options={priorities}
        onChange={(v) => update({ priority: v ? (v as RecordItem['priority']) : undefined })}
      />
      <Select<string>
        label="Lead"
        value={item.owner ?? ''}
        options={[{ value: '', label: item.owner ? 'No lead' : 'Lead', icon: <UserRound /> }, ...people]}
        onChange={(owner) => update({ owner: owner || undefined })}
      />
      <MultiSelect
        label="Members"
        value={item.people ?? []}
        options={people}
        onChange={(people) => update({ people })}
      />
      <DatePicker
        label="Start"
        icon={<CalendarArrowUp />}
        boundary="start"
        value={item.start}
        max={item.target}
        onChange={(start) => update({ start })}
      />
      <DatePicker
        label="Target"
        icon={<CalendarFold />}
        boundary="end"
        value={item.target}
        min={item.start}
        onChange={(target) => update({ target })}
      />
      <MultiSelect
        label="Labels"
        placeholder="Search or create a label…"
        icon={<Tag />}
        allowCreate
        value={item.labels ?? []}
        options={labels.map((label) => ({ label, value: label, icon: <Tag /> }))}
        onChange={(labels) => update({ labels })}
      />
      {link && (
        <MultiSelect
          label="Dependencies"
          placeholder="Depends on…"
          icon={<Workflow />}
          value={dependencies}
          options={projects}
          onChange={link}
        />
      )}
    </div>
  )
}
