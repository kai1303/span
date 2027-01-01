import { Glyph } from '../../../controls/Status'
import { useState } from 'react'
import { ChevronDown, ChevronRight, Plus, ChartNoAxesCombined } from 'lucide-react'
import { Button, Collapse, HealthIndicator, Panel } from '../../../design-system'
import { Status, type StatusEdit } from '../../../design-system/WorkflowStatus'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { RecordItem } from '../../../workspace'
import { colors } from '../../delivery/colors'
import { type Detail, type Index } from './model'
import { Health, period, Progress, Results } from './Progress'
import type { Action } from './ResultDialog'
import './rows.css'

export type RowProps = StatusEdit & {
  rows: RecordItem[]
  today: string
  index: Index
  selected?: string
  close: () => void
  inspect: (item: RecordItem, button: HTMLButtonElement) => void
  open: (item: RecordItem) => void
  act: (item: RecordItem, action: Action) => void
}
export function Actions({ item, act }: { item: RecordItem; act: RowProps['act'] }) {
  return (
    <div className="line ok-actions">
      <Button variant="quiet" onClick={() => act(item, 'Add key result')}>
        <Plus />
        Key result
      </Button>
      <Button variant="pill" className="end" onClick={() => act(item, 'Check-in')}>
        <ChartNoAxesCombined />
        Check-in
      </Button>
    </div>
  )
}
export function Projects({ detail, open }: { detail: Detail; open: RowProps['open'] }) {
  if (!detail.projects.length) return null
  return (
    <div className="ok-projects">
      <h2>
        Linked projects <small>{detail.projects.length}</small>
      </h2>
      {detail.projects.map(({ project, health }) => (
        <Button
          className="line dc-task"
          key={project.id}
          data-record-link={project.id}
          onClick={() => open(project)}
        >
          <Glyph item={project} />
          <span className="clip">{project.title}</span>
          <span className="end">
            <HealthIndicator label={health} color={colors[health as keyof typeof colors] ?? 'var(--muted)'} />
          </span>
        </Button>
      ))}
    </div>
  )
}
function Objective({
  item,
  today,
  index,
  selected,
  close,
  inspect,
  open,
  act,
  change,
  busy,
}: { item: RecordItem } & Omit<RowProps, 'rows'>) {
  const [showResults, toggle] = useState(true)
  const rowProps = useRecordRows()
  const detail = index.details.get(item.id)!
  const { owner, health, keys, risks } = detail
  const active = selected === item.id
  const expanded = showResults && !active
  return (
    <Panel className={'pane ok-card' + (active ? ' ok-current' : '')}>
      <div className="ok-head">
        <Button
          variant="quiet"
          aria-label={(expanded ? 'Collapse ' : 'Expand ') + item.title}
          aria-expanded={expanded}
          onClick={() => {
            if (active) close()
            toggle(!expanded)
          }}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
        </Button>
        <Button
          {...rowProps(item, (button) => inspect(item, button))}
          className="ok-title"
          aria-expanded={active}
          onClick={() => open(item)}
        >
          {item.title}
        </Button>
        <Health value={health} />
      </div>
      <div className="line ok-meta">
        <Status item={item} change={change} busy={busy} />
        <span>{owner?.title ?? 'Unassigned'}</span>
        <span>{period(item, today)}</span>
      </div>
      <Progress detail={detail} />
      <Collapse open={expanded}>
        <Results detail={detail} />
        <Projects {...{ detail, open }} />
        <Actions {...{ item, act }} />
      </Collapse>
      {!expanded && (
        <small className="ok-count">
          {keys.length} key result{keys.length !== 1 ? 's' : ''}
          {!!risks.length && (
            <span>
              {' '}
              · {risks.length} project{risks.length !== 1 ? 's' : ''} needing attention
            </span>
          )}
        </small>
      )}
    </Panel>
  )
}
export function ObjectiveRows({ rows, ...props }: RowProps) {
  return (
    <div className="ok-list">
      {rows.map((item) => (
        <Objective key={item.id} item={item} {...props} />
      ))}
    </div>
  )
}
