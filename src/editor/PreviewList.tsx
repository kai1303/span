import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Collapse, Panel } from '../design-system/primitives'
import type { RecordItem } from '../workspace'
import './preview-list.css'

type Props = {
  title: string
  empty: string
  rows: RecordItem[]
  summary?: RecordItem[]
  limit: number
  render: (row: RecordItem) => ReactNode
}

export function PreviewList({ title, empty, rows, summary, limit, render }: Props) {
  const [expanded, setExpanded] = useState(false)
  const compact = rows.length > limit && summary?.length ? summary : rows
  return (
    <Panel aria-label={title}>
      <div className="line preview-list-heading">
        <strong>{title}</strong>
        <small>{rows.length}</small>
        {rows.length > limit && (
          <Button
            variant="quiet"
            className="end"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : 'Show all ' + rows.length}
            <ChevronDown />
          </Button>
        )}
      </div>
      {!rows.length && <small>{empty}</small>}
      <Collapse open={!!rows.length} resize>
        {(expanded ? rows : compact.slice(0, limit)).map(render)}
      </Collapse>
    </Panel>
  )
}
