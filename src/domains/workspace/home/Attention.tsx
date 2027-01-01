import { useRecordRows } from '../../../collections/useRecordRows'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { TwoToneIcon, type TwoToneGlyph } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Button, Collapse, Tooltip } from '../../../design-system/primitives'
import type { Kind } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import type { ContributorWork } from '../contributor'
import { attention } from '../domain'
import { Panel, dayLabel } from './Panel'

const limit = 6
const icons: Partial<Record<Kind, TwoToneGlyph>> = {
  meeting: workspaceGlyphs.calendar,
  risk: workspaceGlyphs.risks,
  decision: workspaceGlyphs.decisions,
}

export function Attention({
  items,
  today,
  create,
  open,
  go,
  work,
}: SummaryProps & { work?: ContributorWork }) {
  const rowProps = useRecordRows()
  const [expanded, expand] = useState(false)
  const queue = work?.queue ?? attention(items, today)
  const tasksOnly = !!work
  const lookup = new Map(items.map((i) => [i.id, i.title]))
  const render = ({ r, rank, label }: (typeof queue)[number]) => {
    const glyph = rank === 0 ? workspaceGlyphs.overdue : (icons[r.kind] ?? workspaceGlyphs.time)
    const context = lookup.get(r.projectId) || lookup.get(r.owner ?? '')
    const when = r.kind === 'meeting' && r.start === today ? r.time : r.target && dayLabel(r.target, today)
    const reason = rank === 4 && r.kind === 'issue' ? 'Task' : label
    return (
      <Tooltip
        key={r.id}
        className="eh-row eh-flag"
        {...rowProps(r)}
        data-rank={rank}
        onClick={() => open(r)}
        hint={[r.title, context, label].filter(Boolean).join(' · ')}
      >
        <TwoToneIcon {...glyph} size={16} />
        <span className="eh-subject">{r.title}</span>
        <small className="eh-context clip">{context}</small>
        <small className="eh-reason">{reason}</small>
        <small className="eh-when">{when}</small>
      </Tooltip>
    )
  }
  return (
    <Panel
      title={tasksOnly ? 'Open tasks' : 'Needs attention'}
      onOpen={tasksOnly ? () => go('tasks') : undefined}
      icon={tasksOnly ? 'tasks' : 'risks'}
      count={queue.length}
      action="New task"
      onAdd={() => create('issue', { target: today })}
      empty={tasksOnly ? 'No open tasks.' : 'No overdue work or upcoming deadlines.'}
    >
      {queue.slice(0, limit).map(render)}
      <Collapse open={expanded && queue.length > limit} className="eh-extra">
        {expanded && queue.slice(limit).map(render)}
      </Collapse>
      {queue.length > limit && (
        <Button className="eh-row eh-more" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? 'Show less' : 'Show ' + (queue.length - limit) + ' more'}
          <ChevronDown aria-hidden />
        </Button>
      )}
    </Panel>
  )
}
