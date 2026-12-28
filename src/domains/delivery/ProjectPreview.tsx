import { CircleDashed, Flag, GitPullRequest, Handshake, TriangleAlert } from 'lucide-react'
import { shortDate } from '../../collections/labels'
import { Button, HealthIndicator } from '../../design-system'
import { PreviewList } from '../../editor/PreviewList'
import type { RecordItem } from '../../workspace'
import { colors } from './colors'
import { active } from './domain'
import { projectPreview } from './projectPreviewData'

type Props = {
  project: RecordItem
  items: RecordItem[]
  today: string
  open: (item: RecordItem) => void
}

const taskLimit = 3
const riskLimit = 2
const icons: Partial<Record<RecordItem['kind'], typeof CircleDashed>> = {
  risk: TriangleAlert,
  commitment: Handshake,
  decision: GitPullRequest,
}

export function ProjectPreview({ project, items, today, open }: Props) {
  const { health, signal, tasks, risks, deadlines, complete, total } = projectPreview(project, items, today)
  // Keep the full timeline chronological, but avoid repeating the rows above in its summary.
  const shown = new Set([...tasks.slice(0, taskLimit), ...risks.slice(0, riskLimit)])
  const summary = deadlines.filter((row) => !shown.has(row))
  function record(row: RecordItem, deadline = false) {
    const late = !!row.target && row.target < today
    const risk = row.kind === 'risk'
    const Icon = icons[row.kind] ?? CircleDashed
    const kind = risk ? row.category || 'Risk' : row.kind === 'issue' ? 'Task' : row.kind
    const date = (late ? 'Overdue · ' : '') + shortDate(row.target, today)
    return (
      <Button key={row.id} className="line preview-list-row" onClick={() => open(row)}>
        <Icon aria-label={kind} />
        <span>{row.title}</span>
        <small className="end" data-late={late}>
          {risk && !deadline
            ? [row.health || 'Medium', date].filter(Boolean).join(' · ')
            : date || row.status}
        </small>
      </Button>
    )
  }
  return (
    <div className="preview-list">
      <div className="line preview-list-next">
        {active(project) ? (
          <HealthIndicator label={health} color={colors[health]} />
        ) : (
          <strong>{project.status}</strong>
        )}
        <small className="end">
          {signal?.reason ?? (total ? complete + ' of ' + total + ' tasks done' : 'No tasks linked')}
        </small>
      </div>
      <PreviewList
        title="Open tasks"
        empty="No open tasks"
        rows={tasks}
        limit={taskLimit}
        render={(row) => record(row)}
      />
      <PreviewList
        title="Risks"
        empty="No unresolved risks"
        rows={risks}
        limit={riskLimit}
        render={(row) => record(row)}
      />
      <PreviewList
        title="Upcoming deadlines"
        empty="No upcoming deadlines"
        rows={deadlines}
        summary={summary}
        limit={3}
        render={(row) =>
          row.kind === 'project' ? (
            <div key={row.id} className="line preview-list-next">
              <Flag />
              Project target
              <small className="end">{shortDate(row.target, today)}</small>
            </div>
          ) : (
            record(row, true)
          )
        }
      />
    </div>
  )
}
