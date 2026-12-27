import { useState } from 'react'
import { Button, Donut3D, Initials, Panel } from '../../../design-system'
import { shortDate } from '../../../collections/labels'
import { newSession } from '../../people/conversations'
import type { InsightProps } from '../Summary'
import type { Snapshot } from './model'

export function Coverage({ current, view }: { current: Snapshot; view: InsightProps }) {
  const { members, scheduled, overdue } = current
  const [filter, setFilter] = useState('')
  const toggle = (label: string) => setFilter(filter === label ? '' : label)
  const visible = members.filter((m) => {
    switch (filter) {
      case 'Scheduled':
        return !!m.next
      case 'Unscheduled':
        return !m.next
      case 'Overdue':
        return m.overdue
      case 'No previous':
        return !m.last
      default:
        return true
    }
  })
  const unknown = members.filter((m) => !m.last).length
  return (
    <Panel className="pane ins-panel">
      <div className="line ins-head">
        <h2>1:1 coverage</h2>
        {filter && (
          <Button className="end" variant="quiet" onClick={() => setFilter('')}>
            Show all
          </Button>
        )}
      </div>
      {!members.length ? (
        <small>No team members yet</small>
      ) : (
        <>
          <Donut3D
            label="Next 1:1 scheduled"
            data={[
              { label: 'Scheduled', value: scheduled, color: 'var(--positive)' },
              { label: 'Unscheduled', value: members.length - scheduled, color: 'var(--warning)' },
            ]}
            selected={filter}
            onSelect={toggle}
          />
          <div className="line th-flags">
            <Button
              variant="quiet"
              disabled={!overdue}
              aria-pressed={filter === 'Overdue'}
              onClick={() => toggle('Overdue')}
            >
              {overdue} overdue
            </Button>
            <Button
              variant="quiet"
              disabled={!unknown}
              aria-pressed={filter === 'No previous'}
              onClick={() => toggle('No previous')}
            >
              {unknown} no previous 1:1
            </Button>
          </div>
          {visible.map(({ person, next, last, overdue }) => (
            <Button
              key={person.id}
              className="line ins-row"
              onClick={() =>
                next ? view.open(next) : view.create('meeting', newSession(view.items, person, view.now))
              }
            >
              <Initials name={person.title} />
              <span className="clip">
                {person.title}
                <small data-late={overdue}>
                  {overdue ? 'Overdue · ' : ''}
                  {last ? 'Last ' + shortDate(last, view.today) : 'No prior 1:1'}
                  {person.cadence ? ' · ' + person.cadence : ''}
                </small>
              </span>
              <small className="end">
                {next ? shortDate(next.start, view.today) + ' ' + next.time : 'Schedule 1:1'}
              </small>
            </Button>
          ))}
        </>
      )}
    </Panel>
  )
}
