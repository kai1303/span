import { TwoToneIcon } from './TwoToneIcon'
import { recordGlyphs, workspaceGlyphs } from './workspaceGlyphs'
import { CircleDashed, Ellipsis, TriangleAlert } from 'lucide-react'
import { priorityOptions } from './priorityOptions'
import { Popover, Select, MultiSelect, DatePicker, Initials } from './primitives'
import { stageOptions } from './WorkflowStatus'
import type { RecordItem } from '../workspace'
import { ProjectIcon } from './ProjectIcon'

type Props = { item: RecordItem; items: RecordItem[]; update: (p: Partial<RecordItem>) => void }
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
                {
                  label: 'No objective',
                  value: '',
                  icon: <TwoToneIcon {...recordGlyphs.objective} size={16} />,
                },
                ...items
                  .filter((i) => i.kind === 'objective')
                  .map((i) => ({
                    label: i.title,
                    value: i.id,
                    icon: <TwoToneIcon {...recordGlyphs.objective} size={16} />,
                  })),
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
    .map((p) => ({
      value: p.id,
      label: p.title,
      icon: <ProjectIcon item={p} />,
    }))
  return (
    <div className="line pc-fields">
      <Select<RecordItem['status']>
        label="Status"
        value={item.status}
        options={stageOptions}
        onChange={(status) => update({ status })}
      />
      <Select
        label="Priority"
        value={item.priority ?? ''}
        options={priorityOptions}
        onChange={(priority) => update({ priority: priority || undefined })}
      />
      <Select<string>
        label="Lead"
        value={item.owner ?? ''}
        options={[
          {
            value: '',
            label: item.owner ? 'No lead' : 'Lead',
            icon: <TwoToneIcon {...workspaceGlyphs.person} size={16} />,
          },
          ...people,
        ]}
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
        boundary="start"
        value={item.start}
        max={item.target}
        onChange={(start) => update({ start })}
      />
      <DatePicker
        label="Target"
        icon={<TwoToneIcon {...workspaceGlyphs.flag} size={16} />}
        boundary="end"
        value={item.target}
        min={item.start}
        onChange={(target) => update({ target })}
      />
      <MultiSelect
        label="Labels"
        placeholder="Search or create a label…"
        icon={<TwoToneIcon {...workspaceGlyphs.tag} size={16} />}
        allowCreate
        value={item.labels ?? []}
        options={labels.map((label) => ({
          label,
          value: label,
          icon: <TwoToneIcon {...workspaceGlyphs.tag} size={16} />,
        }))}
        onChange={(labels) => update({ labels })}
      />
      {link && (
        <MultiSelect
          label="Dependencies"
          placeholder="Depends on…"
          icon={<TwoToneIcon {...workspaceGlyphs.link} size={16} />}
          value={dependencies}
          options={projects}
          onChange={link}
        />
      )}
    </div>
  )
}
