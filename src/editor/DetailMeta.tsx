import { investmentReturn, objectiveProgress } from '../domains/strategy/domain'
import type { RecordItem } from '../workspace'

function Measurements({ item }: { item: RecordItem }) {
  const { kind, goal, value, baseline } = item
  if (value == null) return null
  const unit =
    kind === 'pulse'
      ? '/ 5'
      : kind === 'budget' && item.category === 'Headcount'
        ? 'seats'
        : item.unit || (['budget', 'strategy'].includes(kind) ? 'USD' : '')
  const amount = (n: number) => [n.toLocaleString('en-US', { maximumFractionDigits: 6 }), unit].join(' ')
  const progress = kind === 'objective' ? objectiveProgress(item) : undefined
  if (kind === 'objective' && item.keyResults?.length)
    return (
      <span>
        {item.keyResults.length + 1} key results{progress != null && ' · ' + progress + '% progress'}
      </span>
    )
  const roi = kind === 'strategy' ? investmentReturn(item) : undefined
  return (
    <>
      {kind === 'objective' && <span>Baseline {amount(baseline ?? 0)}</span>}
      {kind === 'strategy' && baseline != null && <span>Cost {amount(baseline)}</span>}
      <span>
        {kind === 'strategy' ? 'Expected benefit' : kind === 'budget' ? 'Actual' : 'Current'} {amount(value)}
      </span>
      {goal != null && (
        <span>
          {kind === 'budget' ? 'Approved' : 'Goal'} {amount(goal)}
        </span>
      )}
      {progress != null && <span>{progress}% progress</span>}
      {roi != null && <span>{roi}% expected ROI</span>}
    </>
  )
}
export function DetailMeta({ item }: { item: RecordItem }) {
  const date = [item.start, item.time, item.minutes && item.minutes + ' min'].filter(Boolean).join(' · ')
  return (
    <div className="line ed-meta">
      {item.category && <span>{item.category}</span>}
      {item.health && item.kind !== 'project' && <span>{item.health}</span>}
      {date && <span>{date}</span>}
      {item.execution && <span>{item.execution}</span>}
      {item.autonomy && <span>{item.autonomy}</span>}
      {item.nextStep && <span>{item.nextStep}</span>}
      {item.target && (
        <span>
          {item.kind === 'delegation' ? 'Review' : 'Due'} {item.target}
        </span>
      )}
      {item.focusDate && (
        <span>
          Focus · {item.focusDate} {item.focusTime}
        </span>
      )}
      <Measurements item={item} />
    </div>
  )
}
