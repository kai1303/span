import { ArrowUpRight } from 'lucide-react'
import { Button, Tooltip } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import type { Signal } from './briefingSignals'
import { impactLabel, type ImpactPath } from './impactAnalysis'
import { dayLabel } from './Panel'
import type { Reminder } from './priorityQueue'

export type WorkLinks = {
  today: string
  related?: Signal[]
  tasks?: Reminder[]
  inspect: (id: string) => void
  previewProps: (
    ids: string[],
  ) => Pick<
    React.HTMLAttributes<HTMLButtonElement>,
    'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'
  >
}

type Props = WorkLinks &
  Pick<SummaryProps, 'items' | 'open'> & {
    affected: ImpactPath[]
    paths: boolean
    limit: number
  }

export function AffectedWork({
  items,
  open,
  today,
  related,
  tasks,
  inspect,
  previewProps,
  affected,
  paths,
  limit,
}: Props) {
  const records = new Map(items.map((r) => [r.id, r]))
  const commitments = new Map(related?.map((s) => [s.records[0]?.id, s]))
  const reasons = new Map(tasks?.map((r) => [r.reminder.id, r.reason]))
  // The trace already visits each downstream ID once. Links add context and navigation only.
  const linked = (p: ImpactPath) => commitments.has(p.id) || reasons.has(p.id)
  const ordered = [...affected].sort((a, b) => Number(linked(b)) - Number(linked(a)))
  return (
    <div className="mg-related">
      {ordered.slice(0, limit).map((entry) => {
        const record = records.get(entry.id)
        const commitment = commitments.get(entry.id)
        const reason = reasons.get(entry.id)
        const overdue = entry.target && entry.target < today
        const date = entry.target && dayLabel(entry.target, today)
        const status = overdue ? 'Overdue' : reason === 'Deadline at risk' ? reason : ''
        const label = impactLabel({
          ...entry,
          target: undefined,
          owner: entry.owner || (entry.kind === 'commitment' ? 'Unassigned' : undefined),
        })
        const detail = (
          <>
            <span className="mg-work-label">
              <span>{entry.title}</span>
              <small>{label}</small>
            </span>
            <small className="mg-work-date">{[status, date].filter(Boolean).join(' · ')}</small>
          </>
        )
        return (
          <div key={entry.id}>
            <div className="mg-work">
              {record ? (
                <Button
                  variant="quiet"
                  className="mg-work-link"
                  {...previewProps([entry.id])}
                  onClick={() => (commitment ? inspect(commitment.id) : open(record))}
                >
                  {detail}
                  {!commitment && <ArrowUpRight />}
                </Button>
              ) : (
                <div className="mg-work-link">{detail}</div>
              )}
              {record && commitment && (
                <Tooltip
                  variant="quiet"
                  hint="Open commitment"
                  aria-label={'Open commitment · ' + entry.title}
                  {...previewProps([entry.id])}
                  onClick={() => open(record)}
                >
                  <ArrowUpRight />
                </Tooltip>
              )}
            </div>
            {paths ? (
              <small>
                {entry.reason} · {entry.path.join(' → ')}
              </small>
            ) : (
              entry.reason !== 'Linked work' && <small>{entry.reason}</small>
            )}
          </div>
        )
      })}
    </div>
  )
}
