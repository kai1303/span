import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { AgentEntityCard } from '../../design-system/replies/AgentEntityCard'
import { Button, Collapse, Pill } from '../../design-system/primitives'
import { displayDay } from './onboarding/model'
import type { JourneyScan } from './journeyScan'
import './journey-report.css'

type Row = JourneyScan['journeys'][number]
const title = { onboarding: 'Onboarding', offboarding: 'Offboarding' }
function deadline(date: string, today: string) {
  if (!date) return ''
  if (date === today) return 'Due today'
  const label = date.slice(0, 4) === today.slice(0, 4) ? displayDay(date) : date
  // Treat ISO day keys as calendar days across daylight saving changes.
  if (date < today) {
    const days = (Date.parse(today) - Date.parse(date)) / 86400000
    return label + ' · ' + days + (days === 1 ? ' day overdue' : ' days overdue')
  }
  return 'Due ' + label
}

function PlanResult({ row, today }: { row: Row; today: string }) {
  const [open, expand] = useState(false)
  const [first, ...rest] = row.findings
  function finding(item: Row['findings'][number]) {
    return (
      <div className="journey-finding">
        <div>{item.task}</div>
        <small>
          {[item.stage !== row.current && item.stage, item.owner, deadline(item.date, today)]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {item.reason && <div className="journey-reason">{item.reason}</div>}
      </div>
    )
  }
  const tone = row.status === 'Overdue' ? 'negative' : row.status === 'Blocked' ? 'warning' : 'neutral'
  return (
    <div className="journey-plan">
      <div className="ar-entity-row">
        <AgentEntityCard
          entity={{
            title: row.name,
            label: title[row.kind],
            href: '#/' + row.kind + '/' + row.id,
            avatar: true,
            openLabel: 'Open ' + row.kind + ' for ' + row.name,
            status: row.status,
            tone,
            fields: [['Stage', row.current]],
          }}
        />
        <Pill tone={tone}>{row.status}</Pill>
      </div>
      <small>
        {title[row.kind]} · {row.current}
      </small>
      {first && (
        <div className="journey-result">
          {finding(first)}
          {rest.length > 0 && (
            <>
              <Collapse open={open}>
                {rest.map((f, i) => (
                  <div key={i}>{finding(f)}</div>
                ))}
              </Collapse>
              <Button variant="quiet" aria-expanded={open} onClick={() => expand(!open)}>
                {open ? 'Show less' : 'Show ' + rest.length + ' more'} <ChevronDown aria-hidden />
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function JourneyReport({ scan }: { scan: JourneyScan }) {
  const { journeys, today, scope } = scan
  const [all, show] = useState(false)
  const flagged = journeys.filter((r) => r.findings.length)
  const counts = (['onboarding', 'offboarding'] as const)
    .filter((k) => scope === 'both' || scope === k)
    .map((k) => journeys.filter((r) => r.kind === k).length + ' ' + k)
  const overdue = journeys.filter((r) => r.status === 'Overdue').length
  const blocked = journeys.filter((r) => r.status === 'Blocked').length
  const other = flagged.length - overdue - blocked
  const listed = all ? journeys : flagged.slice(0, 3)
  return (
    <div className="journey-report" role="group" aria-label="Journey status scan">
      <small>
        {displayDay(today)} · {counts.join(' · ')}
      </small>
      <strong>
        {!journeys.length
          ? 'No active plans'
          : !flagged.length
            ? 'No overdue work or blockers'
            : [
                overdue && overdue + ' overdue',
                blocked && blocked + ' blocked',
                other && other + ' due today',
              ]
                .filter(Boolean)
                .join(' · ')}
      </strong>
      {listed.map((row) => (
        <PlanResult key={row.id} row={row} today={today} />
      ))}
      {journeys.length > Math.min(3, flagged.length) && (
        <Button variant="pill" aria-expanded={all} onClick={() => show(!all)}>
          {all ? 'Show less' : journeys.length === 1 ? 'Show plan' : 'Show all ' + journeys.length + ' plans'}
        </Button>
      )}
      <small>Local scan of saved plans · No live access checks</small>
    </div>
  )
}
