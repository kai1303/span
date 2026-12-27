import { useRecordRows } from '../../collections/useRecordRows'
import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Button, Switcher } from '../../design-system/primitives'
import { pendingReview } from './domain'
import type { SummaryProps } from '../contracts'
import type { RecordItem } from '../../workspace'
export function Review({
  records,
  today,
  open,
}: {
  records: RecordItem[]
  today: string
  open: SummaryProps['open']
}) {
  const rowProps = useRecordRows()
  const [tab, choose] = useState<'open' | 'overdue' | 'dueToday' | 'withoutOwner'>('open')
  const review = pendingReview(records, today)
  const tabs = ['open', 'overdue', 'dueToday', 'withoutOwner'] as const
  const labels = { open: 'Open', overdue: 'Overdue', dueToday: 'Due today', withoutOwner: 'Unassigned' }
  const [index, pick] = useState(0)
  const list = review[tab]
  const current = Math.min(index, list.length - 1)
  const first = list[current]
  return (
    <div className="sh-review">
      <div className="line sh-chips">
        <Switcher
          fit
          label="Pending review"
          options={tabs}
          optionLabel={(key) => labels[key]}
          count={(key) => review[key].length}
          value={tab}
          onChange={(key) => {
            choose(key)
            pick(0)
          }}
          onReselect={() => pick(0)}
        />
        {list.length > 1 && (
          <Button variant="quiet" className="end" onClick={() => pick((current + 1) % list.length)}>
            Next · {current + 1}/{list.length}
          </Button>
        )}
      </div>
      {first ? (
        <Button className="line sh-first" {...rowProps(first)} onClick={() => open(first)}>
          <span className="clip">{first.title}</span>
          <small className="end" data-late={Boolean(first.target && first.target < today)}>
            {first.target ? 'Due ' + first.target : 'No deadline'}
          </small>
          <ArrowUpRight />
        </Button>
      ) : (
        <small className="sh-clear">{tab === 'open' ? 'Nothing pending' : 'No matching items'}</small>
      )}
    </div>
  )
}
