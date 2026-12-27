import { CornerDownRight, Pin } from 'lucide-react'
import { Initials, HealthIndicator } from '../../../design-system'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import type { RiskRow } from './riskReview'

export type ViewProps = {
  rows: RiskRow[]
  open: (item: RecordItem) => void
  selected?: string
  inspect: (id: string, trigger: HTMLButtonElement) => void
  today: string
}
const tones = {
  Critical: 'var(--negative)',
  High: 'var(--warning)',
  Medium: 'var(--accent-icon)',
  Low: 'var(--muted)',
}
export function Severity({ row }: { row: RiskRow }) {
  return <HealthIndicator label={row.severity} color={tones[row.severity]} />
}
export function Owner({ row }: { row: RiskRow }) {
  return (
    <span className="line rk-owner" title={row.owner?.title}>
      {row.owner && <Initials name={row.owner.title} />}
      <span className="clip">{row.owner?.title || 'Unassigned'}</span>
    </span>
  )
}
export function Due({ row, today }: { row: RiskRow; today: string }) {
  return (
    <span className="rk-due" data-late={row.overdue || undefined} title={row.item.target || 'No due date'}>
      {row.overdue && <span className="rk-late">Overdue · </span>}
      {shortDate(row.item.target, today) || 'No date'}
    </span>
  )
}
export function RiskName({ row }: { row: RiskRow }) {
  const relation = row.project ? row.relation + ' ' + row.project.title : row.source
  return (
    <span className="rk-name">
      <span className="clip" title={row.item.title}>
        {row.item.pinned && <Pin />}
        {row.item.title}
      </span>
      <small className="line">
        <CornerDownRight />
        <span className="clip" title={relation}>
          {relation}
        </span>
        {row.project && <span className="clip">· {row.source}</span>}
      </small>
    </span>
  )
}
