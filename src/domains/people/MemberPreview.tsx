import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { recordGlyphs } from '../../design-system/workspaceGlyphs'
import { Glyph } from '../../controls/Status'
import { ChevronRight } from 'lucide-react'
import { shortDate } from '../../collections/labels'
import { Button } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import { prepareConversation } from './domain'
import { PreviewList } from '../../editor/PreviewList'

type Props = {
  personId: string
  items: RecordItem[]
  today: string
  now: Date
  open: (item: RecordItem) => void
}

export function MemberPreview({ personId, items, today, now, open }: Props) {
  const { next, actions } = prepareConversation(items, personId, now)
  function action(row: RecordItem) {
    const late = !!row.target && row.target < today
    return (
      <Button key={row.id} className="line preview-list-row" onClick={() => open(row)}>
        <Glyph item={row} label={row.kind === 'commitment' ? 'Commitment' : 'Task'} />
        <span>{row.title}</span>
        <small className="end" data-late={late}>
          {late && 'Overdue · '}
          {shortDate(row.target, today) || row.status}
        </small>
      </Button>
    )
  }
  return (
    <div className="preview-list">
      {next ? (
        <Button className="line preview-list-row preview-list-next" onClick={() => open(next)}>
          <TwoToneIcon {...recordGlyphs.meeting} size={16} />
          <strong>Next 1:1</strong>
          <span className="end">
            {[shortDate(next.start, today), next.time, next.minutes && next.minutes + ' min']
              .filter(Boolean)
              .join(' · ')}
          </span>
          <ChevronRight />
        </Button>
      ) : (
        <div className="line preview-list-next">
          <TwoToneIcon {...recordGlyphs.meeting} size={16} />
          <strong>Next 1:1</strong>
          <small className="end">Not scheduled</small>
        </div>
      )}
      <PreviewList
        title="Open actions"
        rows={actions}
        limit={4}
        empty="No open tasks or commitments"
        render={action}
      />
    </div>
  )
}
