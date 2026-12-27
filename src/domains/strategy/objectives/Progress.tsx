import { HealthIndicator, ProgressBar } from '../../../design-system'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import { objectiveProgress } from '../domain'
import { colors, measurements, type Detail, type Health as HealthLabel } from './model'

export function Health({ value }: { value: HealthLabel }) {
  return <HealthIndicator label={value} color={colors[value]} />
}
export function period(item: RecordItem, today: string) {
  const start = shortDate(item.start, today),
    end = shortDate(item.target, today)
  return start && end ? start + ' – ' + end : end ? 'Due ' + end : start ? 'Starts ' + start : 'No dates'
}
export function Progress({ detail }: { detail: Detail }) {
  const { score, expected } = detail
  return (
    <div className="ok-progress">
      <div className="line">
        <span>{score == null ? 'No measurement' : score + '% complete'}</span>
        <small className="end">{expected == null ? 'No schedule' : expected + '% expected'}</small>
      </div>
      <div className="ok-track">
        <ProgressBar value={score ?? 0} label="Objective progress" />
        {expected != null && <i aria-hidden style={{ left: expected + '%' }} />}
      </div>
    </div>
  )
}
export function Results({ detail }: { detail: Detail }) {
  return (
    <div className="ok-results">
      <h2>
        Key results <small>{detail.keys.length}</small>
      </h2>
      {detail.keys.map((key, i) => {
        const score = objectiveProgress(key)
        const [base, current, goal] = measurements(key)
        return (
          <div className="ok-result" key={i === 0 ? 'primary' : 'extra-' + key.id}>
            <span className="ok-result-name">{key.title}</span>
            <small className="ok-values">
              Baseline {base} <span>→</span> Current <b>{current}</b> <span>→</span> Target {goal}
            </small>
            <span className="ok-score">{score == null ? '—' : score + '%'}</span>
          </div>
        )
      })}
    </div>
  )
}
