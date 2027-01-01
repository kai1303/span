import { Glyph } from '../../../controls/Status'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import type { ReactNode } from 'react'
import { Button, Collapse } from '../../../design-system/primitives'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { SummaryProps } from '../../contracts'
import { dayLabel } from './Panel'
import type { Reminder } from './priorityQueue'

export function ReminderRow({
  row,
  index,
  highlight,
  advice,
  selected,
  toggle,
  today,
  open,
}: Pick<SummaryProps, 'open' | 'today'> & {
  row: Reminder
  index: number
  advice?: ReactNode
  selected: boolean
  toggle: () => void
  highlight?: Pick<
    React.HTMLAttributes<HTMLButtonElement>,
    'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'
  >
}) {
  const record = useRecordRows()
  const item = row.reminder
  const overdue = row.day && row.day < today
  const glyph =
    item.kind === 'meeting'
      ? workspaceGlyphs.calendar
      : item.kind === 'decision'
        ? workspaceGlyphs.decisions
        : overdue
          ? workspaceGlyphs.overdue
          : workspaceGlyphs.time
  return (
    <article>
      <div className="mg-reminder">
        <Button className="eh-row eb-row" {...record(item)} {...highlight} onClick={() => open(item)}>
          <small className="mg-number" aria-hidden>
            {String(index + 1).padStart(2, '0')}
          </small>
          <span className="eb-type">
            {item.kind === 'issue' && !overdue ? <Glyph item={item} /> : <TwoToneIcon {...glyph} size={15} />}
          </span>
          <span className="clip eb-title">{item.title}</span>
          <small className="clip eb-meta">{row.context}</small>
          <small className="eb-date">
            {item.kind === 'meeting' && item.start === today
              ? item.time
              : row.day && dayLabel(row.day, today)}
          </small>
          <ArrowUpRight />
        </Button>
        {advice && (
          <Button
            variant="quiet"
            aria-label="Recommendation"
            aria-description={item.title}
            aria-expanded={selected}
            onClick={toggle}
          >
            <ChevronDown />
          </Button>
        )}
      </div>
      {advice && (
        <Collapse open={selected}>
          <div className="eb-detail">{advice}</div>
        </Collapse>
      )}
    </article>
  )
}
