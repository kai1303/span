import { useMemo, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import { Anchor, Button, Panel, Tooltip } from '../../../design-system/primitives'
import { SankeyChart } from '../../../design-system/home/SankeyChart'
import { sankeyLayout, flowSelection } from '../../../design-system/home/sankey'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { RecordItem } from '../../../workspace'
import type { exposurePaths } from './management'
import { visibleKnowledge } from '../knowledgeMap'
import { impactLabel } from './impactAnalysis'

export function ImpactMap({
  flow,
  items,
  open,
  inspect,
}: {
  flow: ReturnType<typeof exposurePaths>
  items: RecordItem[]
  open: (r: RecordItem) => void
  inspect: (id: string) => void
}) {
  const [selection, select] = useState('')
  const record = useRecordRows()
  const { paths, partial } = flow
  const layout = useMemo(() => sankeyLayout(paths), [paths])
  const current = flowSelection(layout, selection)
  const selected = current ? paths.filter((p) => current.ids.includes(p.id)) : []
  const rows = useMemo(() => new Map(visibleKnowledge(items).map((r) => [r.id, r])), [items])
  const records = [...new Set(selected.flatMap((p) => p.via))].flatMap((id) => rows.get(id) ?? [])
  return (
    <Panel className="mg-map" aria-label="Impact map">
      <div className="line mg-label">
        <h3>Impact map</h3>
        <small>
          {paths.length}
          {partial ? '+' : ''} {paths.length === 1 ? 'path' : 'paths'}
        </small>
        <Anchor className="quiet end" href="#/knowledge">
          Knowledge <ArrowUpRight />
        </Anchor>
      </div>
      <SankeyChart
        layout={layout}
        label="Delivery impact"
        headings={['Upstream', 'Work', 'Impact']}
        selected={current?.key ?? ''}
        onSelect={select}
      />
      {current && (
        <div className="mg-trace">
          <div className="line">
            <strong>Linked work</strong>
            <Tooltip
              variant="quiet"
              className="end"
              aria-label="Clear selection"
              hint="Clear selection"
              onClick={() => select('')}
            >
              <X />
            </Tooltip>
          </div>
          {Array.from(new Set(selected.map((p) => p.signal))).map((s) => (
            <Button key={s.id} variant="quiet" onClick={() => inspect(s.id)}>
              Inspect {s.title} <ArrowUpRight />
            </Button>
          ))}
          {records.map((row) => {
            const target = selected.find((p) => p.path.id === row.id)?.path
            return (
              <Button key={row.id} className="mg-record" {...record(row)} onClick={() => open(row)}>
                <span className="clip">{row.title}</span>
                <small className="clip">{target ? impactLabel(target) : row.kind}</small>
              </Button>
            )
          })}
          {selected
            .filter((p) => !rows.has(p.path.id))
            .map((p) => (
              <p key={p.id}>
                {p.path.title} · {p.path.reason}
              </p>
            ))}
        </div>
      )}
    </Panel>
  )
}
