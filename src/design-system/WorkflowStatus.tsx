import './workflow-status.css'
import { Circle, CircleCheck, CircleDashed, CircleDot, CircleSlash, type LucideIcon } from 'lucide-react'
import { stages, type RecordItem, type Stage } from '../workspace'
import { Select } from './primitives'

const stageIcons: Record<Stage, LucideIcon> = {
  Backlog: CircleDashed,
  Planned: Circle,
  'In Progress': CircleDot,
  Completed: CircleCheck,
  Canceled: CircleSlash,
}
export type StatusEdit = {
  change: (next: RecordItem) => void
  busy?: boolean
}
export function Status(props: { stage: Stage } | ({ item: RecordItem } & StatusEdit)) {
  if ('item' in props) {
    const { item, change, busy } = props
    return (
      <Select
        className="row-status"
        label={'Status for ' + item.title}
        title={'Change status · ' + item.status}
        placeholder="Change status…"
        value={item.status}
        options={item.kind === 'project' ? stageOptions : taskStages}
        onChange={(status) => change({ ...item, status })}
        disabled={busy}
      />
    )
  }
  const { stage } = props
  return (
    <span className="line state" data-state={stage}>
      <StageIcon stage={stage} />
      {stage}
    </span>
  )
}
export function StageIcon({ stage, label }: { stage: Stage; label?: string }) {
  const Icon = stageIcons[stage]
  return <Icon data-state={stage} role={label ? 'img' : undefined} aria-label={label} />
}

const shape =
  'M2.95778 3.02069L5.70777 1.36023C6.50244 0.88041 7.49756 0.88041 8.29223 1.36024L11.0422 3.02074C11.7918 3.47336 12.25 4.2852 12.25 5.16086V8.84803C12.25 9.7251 11.7904 10.5381 11.0388 10.9902L8.29114 12.6433C7.49693 13.1211 6.50355 13.1203 5.71011 12.6412L2.95775 10.9792C2.20815 10.5266 1.75 9.7148 1.75 8.83911V5.16082C1.75 4.28516 2.20816 3.47332 2.95778 3.02069Z'
const colors = {
  Backlog: '#f2994a',
  Planned: '#bec2c8',
  'In Progress': '#f2c94c',
  Completed: 'var(--positive)',
  Canceled: 'var(--negative)',
}

function ProjectStage({ stage }: { stage: Stage }) {
  const solid = stage === 'Completed' || stage === 'Canceled'
  return (
    <svg aria-hidden data-project-stage={stage} viewBox="-1 -1 16 16" color={colors[stage]} fill="none">
      <path
        d={shape}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="bevel"
        strokeDasharray={stage === 'Backlog' ? '1.65 1.35' : undefined}
        strokeDashoffset="2.3"
        fill={solid ? 'currentColor' : 'none'}
      />
      {stage === 'In Progress' && <path d="M7 3.3 10 5.1v3.8L7 10.7Z" fill="currentColor" />}
      {solid && (
        <path
          d={stage === 'Completed' ? 'm4.4 7.2 1.7 1.7 3.6-3.8' : 'm5 5 4 4m0-4-4 4'}
          stroke="var(--raised)"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  )
}
export const stageOptions = stages.map((value, index) => ({
  value,
  label: value,
  icon: <ProjectStage stage={value} />,
  shortcut: String(index + 1),
}))
const taskStages = stageOptions.map((option) => ({
  ...option,
  icon: <StageIcon stage={option.value} />,
}))
