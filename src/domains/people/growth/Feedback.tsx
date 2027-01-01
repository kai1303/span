import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { Plus, Star } from 'lucide-react'
import { Button, Panel, Select, SearchField } from '../../../design-system/primitives'
import { useRecordRows } from '../../../collections/useRecordRows'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import { growthType } from '../domain'
import { evidenceLabel } from './notes'
import { entryDate } from './queries'
import type { ViewProps } from './types'

export function FeedbackRow({
  note,
  compact,
  items,
  today,
  open,
  edit,
}: ViewProps & { note: RecordItem; compact?: boolean }) {
  const rowProps = useRecordRows()
  const links = items.filter((r) => r.id === note.sourceId || r.id === note.projectId)
  const type = growthType(note)
  return (
    <div className="gp-feedback">
      <div className="line">
        {type === 'Recognition' ? (
          <TwoToneIcon className="gp-star" {...workspaceGlyphs.recognition} size="auto" />
        ) : (
          <TwoToneIcon {...workspaceGlyphs.reviews} size="auto" />
        )}
        <Button className="gp-title" {...rowProps(note)} onClick={() => open(note)}>
          {note.title}
        </Button>
        <small className="end">{shortDate(entryDate(note), today)}</small>
        {!compact && (
          <Button variant="quiet" onClick={() => edit(note)}>
            Edit
          </Button>
        )}
      </div>
      {!compact && (
        <>
          {note.body && <p>{note.body}</p>}
          <div className="line gp-meta">
            <small>
              {type}
              {note.status === 'Canceled' ? ' · Canceled' : ''}
            </small>
            {links.map((r) => (
              <Button key={r.id} className="clip" data-record-link={r.id} onClick={() => open(r)}>
                {evidenceLabel(r)}
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function Feedback(props: ViewProps) {
  const { add, data } = props
  const [filter, setFilter] = useState('')
  const [query, search] = useState('')
  const visible = data.feedback.filter(
    (r) =>
      (!filter || growthType(r) === filter) &&
      [r.title, r.body].join(' ').toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <Panel className="oo-section" data-record-group>
      <div className="line gp-actions">
        <Button variant="pill" onClick={() => add('Feedback')}>
          <Plus />
          Feedback
        </Button>
        <Button variant="pill" onClick={() => add('Recognition')}>
          <Star />
          Recognition
        </Button>
      </div>
      <div className="line gp-actions">
        <SearchField label="Search feedback" value={query} onChange={(e) => search(e.target.value)} />
        <Select<string>
          label="Feedback type"
          value={filter}
          options={[
            { value: '', label: 'All types' },
            ...Array.from(new Set(data.feedback.map(growthType)), (value) => ({ value, label: value })),
          ]}
          onChange={setFilter}
        />
      </div>
      {!visible.length && (
        <small>{data.feedback.length ? 'No matching feedback' : 'No feedback or recognition recorded'}</small>
      )}
      {visible.map((note) => (
        <FeedbackRow {...props} key={note.id} note={note} />
      ))}
    </Panel>
  )
}
