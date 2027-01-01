import { TwoToneIcon } from './TwoToneIcon'
import { recordGlyphs, workspaceGlyphs } from './workspaceGlyphs'
import { CalendarDays, CornerDownRight, Link2, Repeat2, Timer, Users, Circle, CircleDot } from 'lucide-react'
import { Select, MultiSelect, Initials, Popover, DatePicker } from './primitives'
import { IssueIcon } from './detail/IssueIcon'
import { MenuList } from './primitives/Menus'
import { priorityOptions } from './priorityOptions'
import { ProjectIcon } from './ProjectIcon'
import { TaskIcon } from './TaskIcon'
import { StageIcon } from './WorkflowStatus'
import type { RecordItem, Stage } from '../workspace'

export const states = [
  { value: 'Backlog', label: 'Backlog', icon: <TaskIcon name="backlog" />, shortcut: '1' },
  { value: 'Planned', label: 'Todo', icon: <Circle />, shortcut: '2' },
  { value: 'In Progress', label: 'In Progress', icon: <CircleDot color="#f2c94c" />, shortcut: '3' },
  { value: 'Completed', label: 'Done', icon: <StageIcon stage="Completed" />, shortcut: '4' },
  { value: 'Canceled', label: 'Canceled', icon: <StageIcon stage="Canceled" />, shortcut: '5' },
] as const
const actions = [
  { value: 'date', label: 'Set due date', icon: <CalendarDays />, shortcut: '⇧ D' },
  { value: 'repeat', label: 'Make recurring…', icon: <Repeat2 /> },
  { value: 'link', label: 'Add link…', icon: <Link2 />, shortcut: 'Ctrl L' },
  { value: 'child', label: 'Add subtask', icon: <CornerDownRight />, shortcut: '⌘ ⇧ O', divider: true },
  { value: 'estimate', label: 'Focus estimate', icon: <Timer />, divider: true },
  { value: 'people', label: 'People', icon: <Users /> },
] as const
export type TaskAction = (typeof actions)[number]['value']
type Props = {
  item: RecordItem
  items: RecordItem[]
  update: (patch: Partial<RecordItem>) => void
  choose?: (key: TaskAction) => void
  layout?: 'rail' | 'inline' | 'child'
  showDate?: boolean
  showPeople?: boolean
}
export function TaskProperties({ item, items, update, choose, showDate, showPeople, layout }: Props) {
  const rail = layout === 'rail'
  const child = layout === 'child'
  const people = items
    .filter((r) => r.kind === 'person' || r.kind === 'stakeholder')
    .map((r) => ({ value: r.id, label: r.title, icon: <Initials name={r.title} /> }))
  const labels = new Set([
    ...items.filter((r) => r.kind === 'issue').flatMap((r) => r.labels ?? []),
    ...(item.labels ?? []),
  ])
  const project = (
    <>
      {' '}
      {rail && <h3>Project</h3>}
      {!child && (
        <Select<string>
          label="Project"
          triggerLabel={item.projectId ? undefined : rail ? 'Add to project' : 'Project'}
          value={item.projectId}
          onChange={(projectId) => update({ projectId })}
          options={[
            { value: '', label: 'No project', icon: <TwoToneIcon {...recordGlyphs.project} size={16} /> },
            ...items
              .filter((r) => r.kind === 'project')
              .map((r) => ({ value: r.id, label: r.title, icon: <ProjectIcon item={r} /> })),
          ]}
        />
      )}
    </>
  )
  const labelControl = (
    <>
      {' '}
      {rail && <h3>Labels</h3>}
      <MultiSelect<string>
        label={rail ? 'Add label' : 'Labels'}
        icon={<TwoToneIcon {...workspaceGlyphs.tag} size={16} />}
        value={item.labels ?? []}
        placeholder="Add labels…"
        allowCreate
        options={[...labels].map((label) => ({
          value: label,
          label,
          icon: <TwoToneIcon {...workspaceGlyphs.tag} size={16} />,
        }))}
        onChange={(labels) => update({ labels })}
      />
    </>
  )
  const schedule = (
    <>
      {' '}
      {(showDate || item.target) && (
        <DatePicker label="Due date" value={item.target} onChange={(target) => update({ target })} />
      )}
      {(showPeople || !!item.people?.length) && (
        <MultiSelect<string>
          label="People"
          value={item.people ?? []}
          options={people}
          onChange={(people) => update({ people })}
        />
      )}
    </>
  )
  return (
    <div className={rail ? 'it-rail' : 'tc-properties'}>
      {rail && <h3>Properties</h3>}
      {!child && (
        <Select<Stage>
          label="Status"
          options={rail ? [{ ...states[0], icon: <IssueIcon name="backlog" /> }, ...states.slice(1)] : states}
          value={item.status}
          onChange={(status) => update({ status })}
        />
      )}
      <Select
        label="Priority"
        triggerLabel={item.priority || (rail ? 'Set priority' : 'Priority')}
        options={priorityOptions}
        value={item.priority ?? ''}
        onChange={(priority) => update({ priority: priority || undefined })}
      />
      <Select<string>
        label="Assignee"
        triggerLabel={item.owner ? undefined : rail ? 'Assign' : 'Assignee'}
        value={item.owner ?? ''}
        onChange={(owner) => update({ owner: owner || undefined })}
        options={[
          { value: '', label: 'Unassigned', icon: <TwoToneIcon {...workspaceGlyphs.person} size={16} /> },
          ...people,
        ]}
      />
      {rail ? (
        <>
          {schedule}
          {labelControl}
          {project}
        </>
      ) : (
        <>
          {project}
          {labelControl}
          {schedule}
        </>
      )}
      {choose && (
        <Popover
          label="More actions"
          surface="ds-single"
          className="ds-trigger tc-more"
          trigger={<TaskIcon name="more" />}
        >
          {(close) => {
            const select = (key: TaskAction) => {
              close()
              choose(key)
            }
            return (
              <div
                onKeyDownCapture={(event) => {
                  if (event.nativeEvent.isComposing || event.repeat || event.altKey) return
                  const key = event.key.toLowerCase()
                  const action =
                    event.shiftKey && key === 'd' && !event.metaKey && !event.ctrlKey
                      ? 'date'
                      : event.ctrlKey && key === 'l'
                        ? 'link'
                        : (event.ctrlKey || event.metaKey) && event.shiftKey && key === 'o'
                          ? 'child'
                          : undefined
                  if (!action) return
                  event.preventDefault()
                  event.stopPropagation()
                  select(action)
                }}
              >
                <MenuList
                  mode="single"
                  options={actions}
                  selected={[]}
                  placeholder="Filter…"
                  label="More actions"
                  choose={select}
                />
              </div>
            )
          }}
        </Popover>
      )}
    </div>
  )
}
