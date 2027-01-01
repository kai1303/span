import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { SlidersHorizontal } from 'lucide-react'
import { Button, EmptyState, Initials, Panel, Pill, ProgressBar } from '../../../design-system/primitives'
import { hours, type Forecast } from './model'

type Props = { data: Forecast; configure: () => void; addPerson: () => void }
export function Summary({ data, configure, addPerson }: Props) {
  const { members, human, available, review, runtime, over, missing, unassigned, ready } = data
  const gap = available - human
  const metrics = [
    {
      label: 'Human capacity',
      icon: workspaceGlyphs.calendar,
      value: available,
      note: members.length + (members.length === 1 ? ' team member' : ' team members'),
    },
    {
      label: 'Planned effort',
      icon: workspaceGlyphs.team,
      value: human,
      note: missing
        ? 'Partial estimate'
        : hours(Math.abs(gap)) + (gap < 0 ? ' over capacity' : ' free across team'),
    },
    {
      label: 'Review & verification',
      icon: workspaceGlyphs.tasks,
      value: review,
      note: 'Included in effort',
    },
    { label: 'Agent runtime', icon: workspaceGlyphs.agent, value: runtime, note: 'Separate from effort' },
  ]
  return (
    <>
      <Panel className="pane cap-metrics">
        {metrics.map(({ icon, label, value, note }) => (
          <div key={label}>
            <span className="line">
              <TwoToneIcon {...icon} size="auto" />
              {label}
            </span>
            <strong>{hours(value)}</strong>
            <small>{note}</small>
          </div>
        ))}
      </Panel>
      <Panel className="cap-team">
        <div className="line cap-wrap">
          <h2>Team load</h2>
          <span role="status" className="line cap-wrap">
            {!!over.length && <Pill tone="negative">{over.length} overloaded</Pill>}
            {!!missing && <Pill tone="warning">{missing} incomplete</Pill>}
            {!!unassigned && <Pill tone="warning">{unassigned} unassigned</Pill>}
            {ready && <Pill tone="positive">Within capacity</Pill>}
          </span>
          <Button variant="pill" className="end" onClick={configure}>
            <SlidersHorizontal />
            Availability
          </Button>
        </div>
        {!members.length && (
          <EmptyState variant="compact">
            Choose members in Availability or{' '}
            <Button variant="quiet" onClick={addPerson}>
              Add team member
            </Button>
          </EmptyState>
        )}
        {members.map((m) => {
          const overloaded = over.includes(m)
          const label = hours(m.load) + ' / ' + hours(m.available)
          return (
            <div className="cap-member" key={m.person.id}>
              <span className="line">
                <Initials name={m.person.title} />
                <span className="clip">{m.person.title}</span>
              </span>
              <div className="cap-bar">
                <ProgressBar
                  role="meter"
                  label={m.person.title + ' load'}
                  valueText={label}
                  value={m.available ? (100 * m.load) / m.available : overloaded ? 100 : 0}
                  color={overloaded ? 'var(--negative)' : 'var(--accent)'}
                />
                <small>
                  {hours(m.work)} work · {hours(m.review)} review
                </small>
              </div>
              <span className="cap-total">{label}</span>
              <span className="cap-left" data-over={overloaded}>
                {hours(Math.abs(m.remaining))}
                {overloaded ? ' over' : ' left'}
              </span>
              <small className="cap-breakdown">
                {hours(m.gross)} gross − {hours(m.leave)} leave − {hours(m.meetings)} meetings −{' '}
                {hours(m.support)} support − {hours(m.reserve)} buffer
              </small>
            </div>
          )
        })}
      </Panel>
    </>
  )
}
