import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { ChevronRight, Pin } from 'lucide-react'
import { Button, Initials, Panel } from '../../design-system'
import { shortDate } from '../../collections/labels'
import { useRecordRows } from '../../collections/useRecordRows'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'
import { mapStakeholders } from './domain'
import type { Directory } from './directory'

type Props = Directory & Pick<SummaryProps, 'open' | 'today'> & { layout: 'Map' | 'List' }

function summary(items: RecordItem[], when: string) {
  const kind = items.every((r) => r.kind === items[0].kind) ? items[0].kind : 'item'
  return items.length + ' ' + kind + (items.length > 1 ? 's ' : ' ') + when
}

export function StakeholderRows({ people, details, layout, today, open }: Props) {
  const rowProps = useRecordRows()
  function row(person: RecordItem) {
    const { group, overdue, dueToday, next } = details.get(person.id)!
    return (
      <Button className="sh-person" key={person.id} {...rowProps(person)} onClick={() => open(person)}>
        <Initials name={person.title} />
        <span className="sh-identity">
          <span className="line">
            {person.pinned && <Pin />}
            <span className="clip" title={person.title}>
              {person.title}
            </span>
          </span>
          {person.role && (
            <small className="clip" title={person.role}>
              {person.role}
            </small>
          )}
        </span>
        {layout === 'List' && <small className="sh-engagement">{group}</small>}
        {(person.communication || next) && (
          <span className="sh-contact">
            {person.communication && (
              <small className="clip" title={person.communication}>
                {person.communication}
              </small>
            )}
            {next && (
              <small className="line">
                <TwoToneIcon {...workspaceGlyphs.calendar} size={14} />
                1:1 · {shortDate(next.start, today)} {next.time}
              </small>
            )}
          </span>
        )}
        {(overdue.length > 0 || dueToday.length > 0) && (
          <span className="sh-alerts">
            {overdue.length > 0 && (
              <small title={overdue.map((r) => r.title).join('\n')}>{summary(overdue, 'overdue')}</small>
            )}
            {dueToday.length > 0 && (
              <small className="sh-due" title={dueToday.map((r) => r.title).join('\n')}>
                {summary(dueToday, 'due today')}
              </small>
            )}
          </span>
        )}
        <ChevronRight className="sh-arrow" />
      </Button>
    )
  }
  if (layout === 'List') return <div className="sh-list">{people.map(row)}</div>
  const { groups, unmapped } = mapStakeholders(people)
  return (
    <Panel className="pane sh-matrix">
      {groups.map(({ label, power, interest, people: members }) => (
        <Panel
          key={label}
          className="sh-quadrant"
          aria-label={label}
          data-empty={!members.length || undefined}
        >
          <div className="line">
            <h2>{label}</h2>
            <small className="end">{members.length}</small>
          </div>
          <small>
            {power} power · {interest.toLowerCase()} interest
          </small>
          {members.map(row)}
        </Panel>
      ))}
      {unmapped.length > 0 && (
        <Panel className="sh-quadrant sh-unassessed" aria-label="Unassessed">
          <div className="line">
            <h2>Unassessed</h2>
            <small className="end">{unmapped.length}</small>
          </div>
          {unmapped.map(row)}
        </Panel>
      )}
    </Panel>
  )
}
