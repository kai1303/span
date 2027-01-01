import { motion } from 'motion/react'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { Glyph } from '../../controls/Status'
import { useControlMotion } from '../../design-system/motion'
import { Button, Initials } from '../../design-system/primitives'
import { useRecordRows } from '../../collections/useRecordRows'
import { shortDate } from '../../collections/labels'
import type { SummaryProps } from '../contracts'
import type { RecordItem } from '../../workspace'
import type { Member } from './roster'
import { preparationPath } from './domain'
import { WorkMetrics } from './WorkMetrics'
import { DaysOffButton } from './DaysOff'

type RowProps = Pick<SummaryProps, 'today' | 'open' | 'go'> & {
  member: Member
  manage: (person: RecordItem) => void
}

export function MemberRow({ member, open, go, today, manage }: RowProps) {
  const { person, owned, next } = member
  const rowProps = useRecordRows()
  const { reveal } = useControlMotion()
  return (
    <motion.tr {...reveal} {...rowProps(person)}>
      <th scope="row">
        <Button data-row-title className="line pt-person" onClick={() => open(person)}>
          <Initials name={person.title} />
          <span>
            {person.title}
            <small>
              {person.role || 'Team member'}
              {person.offboarding && ' · Offboarding'}
            </small>
          </span>
        </Button>
      </th>
      <td data-label="Ownership">
        {owned.length ? (
          owned.map((project) => (
            <Button
              data-record-link={project.id}
              className="line pt-project"
              key={project.id}
              onClick={() => open(project)}
            >
              <Glyph item={project} />
              {project.title}
            </Button>
          ))
        ) : (
          <small>Unassigned</small>
        )}
      </td>
      <td data-label="Work">
        <WorkMetrics {...{ member, today, open }} />
      </td>
      <td data-label="Next 1:1">
        <Button
          className="line pt-session"
          onClick={() => go(preparationPath(person.id))}
          aria-label={
            '1:1s with ' + person.title + ', ' + (next ? next.start + ' ' + next.time : 'Unscheduled')
          }
        >
          <TwoToneIcon {...workspaceGlyphs.calendar} size={16} />
          {next ? shortDate(next.start, today) + ' · ' + next.time : 'Unscheduled'}
        </Button>
      </td>
      <td data-label="Days off">
        <DaysOffButton {...{ member, today }} edit={() => manage(person)} />
      </td>
    </motion.tr>
  )
}
