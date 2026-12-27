import { useRecordRows } from '../../../collections/useRecordRows'
import { Users } from 'lucide-react'
import { Button } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { prepareConversation } from '../../people/domain'
import { active } from '../domain'
import { Panel, dayLabel } from './Panel'

export function People({ items, open, go, create, today, now }: SummaryProps & { now?: Date }) {
  const rowProps = useRecordRows()
  const time = now ?? new Date(today + 'T00:00')
  const team = items
    .filter((i) => i.kind === 'person' && active(i))
    .map((person) => ({ person, ...prepareConversation(items, person.id, time) }))
    .sort((a, b) => (a.next?.start || '9999').localeCompare(b.next?.start || '9999'))
  return (
    <Panel
      title="Team & 1:1s"
      icon={Users}
      count={team.length}
      action="Add team member"
      empty="No team members yet."
      onOpen={() => go('team')}
      onAdd={() => create('person')}
    >
      {team.map(({ person, next, actions, growth }) => {
        const initials = person.title
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((s) => s[0])
          .join('')
          .toUpperCase()
        const context = actions.length
          ? actions.length + ' open ' + (actions.length === 1 ? 'action' : 'actions')
          : growth.length
            ? 'Growth follow-up'
            : person.role || 'No open actions'
        return (
          <Button key={person.id} className="eh-row" {...rowProps(person)} onClick={() => open(person)}>
            <span className="eh-initials" aria-hidden>
              {initials}
            </span>
            <span className="eh-main">
              <span className="clip">{person.title}</span>
              <small className="clip">{context}</small>
            </span>
            <small>{next ? '1:1 · ' + dayLabel(next.start, today) : 'No 1:1 set'}</small>
          </Button>
        )
      })}
    </Panel>
  )
}
