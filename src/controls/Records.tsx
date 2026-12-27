import { useRecordRows } from '../collections/useRecordRows'
import { Button, Anchor, Panel } from '../design-system/primitives'
import { ArrowUpRight, Pin } from 'lucide-react'
import { stages, timeline, type RecordItem, type Stage } from '../workspace'
import { Status } from '../design-system/WorkflowStatus'
import { Glyph } from './Status'

export const layouts = ['List', 'Board', 'Timeline'] as const
type Layout = (typeof layouts)[number]
export function Records({
  items,
  onOpen,
  layout = 'List',
  projects = [],
  columns = stages,
  change,
}: {
  items: RecordItem[]
  onOpen: (r: RecordItem) => void
  layout?: Layout
  projects?: RecordItem[]
  columns?: readonly Stage[]
  change?: (r: RecordItem) => void
}) {
  const rowProps = useRecordRows()
  const chart = timeline(items)
  const date = (d: string | number) =>
    new Date(typeof d === 'string' ? d + 'T12:00:00' : d).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(typeof d === 'number' ? { timeZone: 'UTC' } : {}),
    })
  if (layout === 'Timeline')
    return (
      <div className="timeline">
        <div className="line timeline-head">
          <span>{date(chart.first)}</span>
          <span className="end">{date(chart.last)}</span>
        </div>
        {items.map((r) => (
          <Button {...rowProps(r)} key={r.id} className="line record" onClick={() => onOpen(r)}>
            <span className="clip">{r.title}</span>
            <span className="track">
              {r.start || r.target ? (
                <span
                  className="period"
                  style={chart.position(r)}
                  title={[r.start, r.target].filter(Boolean).join(' – ')}
                />
              ) : (
                <small>No dates</small>
              )}
            </span>
          </Button>
        ))}
      </div>
    )
  if (layout === 'Board')
    return (
      <div className="board" data-record-group>
        {columns.map((stage) => {
          const group = items.filter((r) => r.status === stage)
          return (
            <Panel
              key={stage}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const r = items.find((x) => x.id === e.dataTransfer.getData('text/plain'))
                if (r) change?.({ ...r, status: stage })
              }}
            >
              <div className="line board-title">
                <Status stage={stage} />
                <small>{group.length}</small>
              </div>
              {group.map((r) => (
                <Button
                  key={r.id}
                  className="card"
                  {...rowProps(r)}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)}
                  onClick={() => onOpen(r)}
                >
                  <Glyph item={r} /> {r.title}
                  {r.target && <small>{date(r.target)}</small>}
                </Button>
              ))}
            </Panel>
          )
        })}
      </div>
    )
  return (
    <div>
      {items.map((r) => (
        <div key={r.id} className="line record" {...rowProps(r)} data-kind={r.kind}>
          <Button data-row-title className="line record-main" onClick={() => onOpen(r)}>
            <Glyph item={r} />
            <span className="clip">{r.title}</span>
            {r.pinned && <Pin />}
            {r.projectId && (
              <small className="clip parent">{projects.find((i) => i.id === r.projectId)?.title}</small>
            )}
            {(r.kind === 'project' || r.kind === 'issue') && <Status stage={r.status} />}
            <small>{r.target ? date(r.target) : date(new Date(r.updated).toISOString().slice(0, 10))}</small>
          </Button>
          {r.kind === 'link' && (
            <Anchor aria-label={'Open ' + r.title} href={r.body} target="_blank" rel="noreferrer">
              <ArrowUpRight />
            </Anchor>
          )}
        </div>
      ))}
    </div>
  )
}
