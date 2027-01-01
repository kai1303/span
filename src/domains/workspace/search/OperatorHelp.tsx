import { isContributor } from '../identity'
import { CircleHelp } from 'lucide-react'
import { Button, Popover, Select } from '../../../design-system/primitives'
import type { Choice } from './query'

type Props = {
  knowledge: boolean
  choices: Choice[]
  me: string
  identify: (value: string) => void
  insert: (value: string) => void
}

export function OperatorHelp({ knowledge, choices, me, identify, insert }: Props) {
  const people = choices.filter((c) => c.field === 'person')
  const examples = knowledge
    ? ['type:service', isContributor ? 'domain:Operations' : 'domain:Architecture']
    : [
        'is:open',
        'is:closed',
        'is:pinned',
        'is:unassigned',
        'type:task',
        'type:incident',
        'assignee:me',
        'status:in-progress',
        'priority:high',
        'updated:7d',
        'updated:this-week',
        'after:yesterday',
        'before:today',
      ]
  if (!knowledge)
    for (const field of ['project', 'person', 'label']) {
      const choice = choices.find((c) => c.field === field && c.label)
      if (choice) examples.push(field + ':' + JSON.stringify(choice.label))
    }
  return (
    <Popover
      label="Search operators"
      title="Search operators"
      className="quiet"
      align="end"
      surface="ds-panel ws-search-menu"
      trigger={<CircleHelp />}
    >
      {(close) => (
        <>
          <strong>Search operators</strong>
          <small>Combine filters with keywords. Quote names with spaces.</small>
          <div className="line ws-examples">
            {examples.map((example) => (
              <Button
                key={example}
                variant="pill"
                onClick={() => {
                  close()
                  insert(example)
                }}
              >
                <span className="clip">{example}</span>
              </Button>
            ))}
          </div>
          {!knowledge && (
            <>
              <small>
                Saved searches refresh at local midnight. <code>updated:7d</code> covers today and the
                previous six days. After includes the day. Before excludes it.
              </small>
              <div className="ds-panel-row ws-filter">
                Assignee for “me”
                <Select
                  label="My identity"
                  options={[{ value: '', label: 'Personal tasks' }, ...people]}
                  value={me}
                  onChange={identify}
                />
              </div>
              {!me && <small>Personal tasks have no owner and aren’t team tasks.</small>}
            </>
          )}
        </>
      )}
    </Popover>
  )
}
