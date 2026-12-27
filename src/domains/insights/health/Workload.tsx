import { SegmentBar } from '../../../design-system/primitives'
import { Button, Panel, StackedBar3D } from '../../../design-system'
import { shortDate } from '../../../collections/labels'
import type { InsightProps } from '../Summary'
import type { Snapshot, Inspect } from './model'

export function Workload({
  current,
  view,
  inspect,
}: {
  current: Snapshot
  view: InsightProps
  inspect: Inspect
}) {
  const { members, unassignedRows, followUps } = current
  const rows = [
    ...members.map((m) => ({ id: m.person.id, label: m.person.title, work: m.work })),
    { id: '', label: 'Unassigned', work: unassignedRows },
  ]
  const groups = rows.map(({ label, work }) => {
    const late = work.filter((i) => i.target && i.target < view.today)
    const current = work.filter((i) => !i.target || i.target >= view.today)
    return { label, late, current, values: { current: current.length, late: late.length } }
  })
  const max = Math.max(1, ...rows.map((r) => r.work.length))
  return (
    <div className="ins-side th-work">
      <Panel className="pane ins-panel">
        <div className="line ins-head">
          <h2>Workload distribution</h2>
          <small className="end">Tasks + commitments</small>
        </div>
        <StackedBar3D
          label="Workload by team member"
          data={groups}
          series={[
            { key: 'current', label: 'Not overdue' },
            { key: 'late', label: 'Overdue', color: 'var(--negative)' },
          ]}
          onSelect={(i, key) => {
            const g = groups[i]
            inspect(
              g.label + (key === 'late' ? ' · Overdue' : ' · Not overdue'),
              key === 'late' ? g.late : g.current,
            )
          }}
        >
          <div>
            {rows.map(({ id, label, work }, index) => {
              const { late, current: open } = groups[index]
              return (
                <div className="th-load" key={id}>
                  <Button
                    className="clip"
                    disabled={!work.length}
                    onClick={() => inspect(label + ' · Open work', work)}
                  >
                    {label}
                  </Button>
                  <SegmentBar
                    label={label + ' workload'}
                    max={max}
                    segments={[
                      {
                        label: label + ' · ' + open.length + ' not overdue',
                        value: open.length,
                        onSelect: () => inspect(label + ' · Not overdue', open),
                      },
                      {
                        label: label + ' · ' + late.length + ' overdue',
                        value: late.length,
                        tone: 'negative',
                        onSelect: () => inspect(label + ' · Overdue', late),
                      },
                    ]}
                  />
                  <Button disabled={!work.length} onClick={() => inspect(label + ' · Open work', work)}>
                    {work.length} open
                  </Button>
                  <Button
                    disabled={!late.length}
                    data-late={!!late.length}
                    onClick={() => inspect(label + ' · Overdue', late)}
                  >
                    {late.length} late
                  </Button>
                </div>
              )
            })}
          </div>
        </StackedBar3D>
      </Panel>
      <Panel className="pane ins-panel">
        <div className="line ins-head">
          <h2>Open follow-ups</h2>
          <small>{followUps.length} · Private</small>
        </div>
        {!followUps.length && <small>No open actions from 1:1s or growth conversations.</small>}
        {followUps.map((r) => (
          <Button data-record-link={r.id} className="line ins-row" key={r.id} onClick={() => view.open(r)}>
            <span className="clip">{r.title}</span>
            <small className="end">
              {view.items.find((i) => i.id === r.sourceId)?.kind === 'growth' ? 'Growth' : '1:1'}
            </small>
            {r.target && <small data-late={r.target < view.today}>{shortDate(r.target, view.today)}</small>}
          </Button>
        ))}
      </Panel>
    </div>
  )
}
