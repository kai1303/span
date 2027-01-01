import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useMemo, useState } from 'react'
import { ArrowRightLeft, ChevronDown, ClipboardCheck, Pencil, Plus, Sprout, Users } from 'lucide-react'
import {
  Button,
  Collapse,
  EmptyState,
  Initials,
  Panel,
  Pill,
  SearchField,
  Select,
  Switcher,
  Tooltip,
} from '../../../design-system/primitives'
import { useViewMotion } from '../../../design-system/useViewMotion'
import { shortDate } from '../../../collections/labels'
import type { SummaryProps } from '../../contracts'
import type { RecordItem } from '../../../workspace'
import { active } from '../../delivery/policy'
import { memberPath } from '../memberRoutes'
import { executions, tabs, tracker, type Responsibility } from './model'
import { HandoffDialog } from './HandoffDialog'
import type { ExamplePlan } from './handoff'
import { ReviewDialog } from './ReviewDialog'
import './delegation.css'

type Props = SummaryProps & {
  examplePlan?: ExamplePlan
  loadSamples?: () => Promise<void>
  save: (item: RecordItem) => Promise<void>
}
const icons = {
  'Human-led': workspaceGlyphs.person,
  'AI-assisted': workspaceGlyphs.code,
  'Agent-led': workspaceGlyphs.agent,
}
export function DelegationPage(props: Props) {
  const { items, today, create, save } = props
  const [query, search] = useState('')
  const [owner, assign] = useState('')
  const [mode, select] = useState('')
  const [tab, filter] = useState<(typeof tabs)[number]>('Active')
  const [selected, expand] = useState('')
  const [transfer, handOff] = useState<Responsibility>()
  const [review, choose] = useState<Responsibility>()
  const [loading, wait] = useState(false)
  const [error, fail] = useState('')
  const surface = useViewMotion(tab)
  const data = useMemo(() => tracker(items, today, query, owner, mode), [items, today, query, owner, mode])
  const visible = data.views[tab]
  const team = items.filter((r) => r.kind === 'person').sort((a, b) => a.title.localeCompare(b.title))
  if (!data.total)
    return (
      <EmptyState>
        <h2>Track your first responsibility</h2>
        <small>Keep it with you or delegate it to a team member and set a review date.</small>
        <Button variant="primary" onClick={() => create('delegation')}>
          <Plus />
          Add responsibility
        </Button>
        {props.loadSamples && (
          <Button
            variant="quiet"
            disabled={loading}
            onClick={async () => {
              wait(true)
              try {
                await props.loadSamples?.()
              } catch (e) {
                fail((e as Error).message)
                wait(false)
              }
            }}
          >
            Load example responsibilities
          </Button>
        )}
        {error && <small role="alert">{error}</small>}
        {!team.length && (
          <Button variant="quiet" onClick={() => create('person')}>
            Add team member
          </Button>
        )}
      </EmptyState>
    )
  return (
    <Panel className="dg" aria-label="Delegation tracker">
      <div className="line dg-tools">
        <Switcher
          fit
          label="Responsibilities"
          options={tabs}
          value={tab}
          count={(name) => data.views[name].length}
          onChange={(name) => {
            filter(name)
            expand('')
          }}
        />
      </div>
      <div className="line dg-tools">
        <SearchField
          placeholder="Search"
          label="Search responsibilities"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Select
          label="Filter by owner"
          value={owner}
          options={[
            { value: '', label: 'All owners' },
            ...team.map((r) => ({ value: r.id, label: r.title })),
          ]}
          onChange={assign}
        />
        <Select
          label="Filter by execution"
          value={mode}
          options={[
            { value: '', label: 'All workflows' },
            ...executions.map((value) => ({ value, label: value })),
          ]}
          onChange={select}
        />
        {(query || owner || mode) && (
          <Button
            variant="quiet"
            onClick={() => {
              search('')
              assign('')
              select('')
            }}
          >
            Clear
          </Button>
        )}
        <Button variant="quiet" className="end" onClick={() => props.go('capacity')}>
          <TwoToneIcon {...workspaceGlyphs.capacity} size="auto" />
          Capacity planning
        </Button>
      </div>
      <div ref={surface}>
        {!!visible.length && (
          <div className="dg-grid dg-head">
            <span>Responsibility</span>
            <span>Accountable</span>
            <span>Execution</span>
            <span>Autonomy</span>
            <span>Next review</span>
          </div>
        )}
        {visible.map((row) => (
          <DelegationRow
            key={row.item.id}
            row={row}
            props={props}
            transfer={() => handOff(row)}
            review={() => choose(row)}
            expanded={selected === row.item.id}
            toggle={() => expand(selected === row.item.id ? '' : row.item.id)}
          />
        ))}
        {!visible.length && (
          <EmptyState variant="compact">
            {query || owner || mode
              ? 'No matching responsibilities.'
              : tab === 'Review due'
                ? 'No reviews due today or overdue.'
                : 'No responsibilities in this view.'}
          </EmptyState>
        )}
      </div>
      {transfer && (
        <HandoffDialog
          row={transfer}
          items={items}
          today={today}
          examplePlan={props.examplePlan}
          save={save}
          close={() => handOff(undefined)}
          addPerson={() => create('person')}
        />
      )}
      {review && <ReviewDialog row={review} today={today} save={save} close={() => choose(undefined)} />}
    </Panel>
  )
}

type RowProps = {
  row: Responsibility
  props: Props
  expanded: boolean
  toggle: () => void
  transfer: () => void
  review: () => void
}
function DelegationRow({ row, props, expanded, toggle, review, transfer }: RowProps) {
  const { item, person, work, project, due } = row
  const { today, edit, open, go, create } = props
  const action = active(item) ? 'Review' : 'Reopen'
  const late = due && item.target < today
  const last = item.comments?.at(-1)
  return (
    <Panel className="dg-row" data-expanded={expanded}>
      <div className="dg-grid">
        <Button className="line dg-title" aria-expanded={expanded} onClick={toggle}>
          <ChevronDown />
          <span>
            <strong>{item.title}</strong>
            {item.nextStep && active(item) ? (
              <small data-blocked={item.nextStep === 'Needs my input'}>{item.nextStep}</small>
            ) : (
              project && <small>{project.title}</small>
            )}
          </span>
        </Button>
        {person ? (
          <Button className="line dg-person" onClick={() => go(memberPath(person.id))}>
            <Initials name={person.title} />
            <span className="clip">{person.title}</span>
          </Button>
        ) : (
          <span className="line dg-person">
            <TwoToneIcon {...workspaceGlyphs.person} size="auto" />
            Me
          </span>
        )}
        <span className="line dg-mode" data-agent={item.execution === 'Agent-led'}>
          <TwoToneIcon {...icons[item.execution!]} size="auto" />
          {item.execution}
        </span>
        <span className="dg-level">{item.autonomy}</span>
        <span className="dg-date">
          {!active(item) ? (
            item.status
          ) : due ? (
            <Pill tone={late ? 'negative' : 'warning'}>
              {late ? 'Overdue · ' : ''}
              {shortDate(item.target, today)}
            </Pill>
          ) : (
            shortDate(item.target, today) || 'Unscheduled'
          )}
        </span>
        <div className="line dg-actions">
          <Button variant="pill" aria-label={action + ' ' + item.title} onClick={review}>
            {action}
          </Button>
          {active(item) && (
            <Tooltip
              variant="quiet"
              hint="Hand off responsibility"
              aria-label={'Hand off ' + item.title}
              onClick={transfer}
            >
              <ArrowRightLeft />
            </Tooltip>
          )}
          <Tooltip
            variant="quiet"
            hint="Edit responsibility"
            aria-label={'Edit ' + item.title}
            onClick={() => edit(item)}
          >
            <Pencil />
          </Tooltip>
        </div>
      </div>
      <Collapse open={expanded}>
        {expanded && (
          <div className="dg-body">
            {item.body && <p>{item.body}</p>}
            {last && <p className="dg-last">{last.body}</p>}
            {work && (
              <div className="line">
                <small>Linked work</small>
                <Button className="clip" onClick={() => open(work)}>
                  {work.title}
                </Button>
                <small>{work.status}</small>
              </div>
            )}
            <div className="line dg-links">
              {active(item) && (
                <Button variant="quiet" onClick={transfer}>
                  <ArrowRightLeft />
                  Hand off
                </Button>
              )}
              <Button variant="quiet" onClick={() => open(item)}>
                <ClipboardCheck />
                Activity & notes
              </Button>
              {project && (
                <Button variant="quiet" className="clip" onClick={() => open(project)}>
                  {project.title}
                </Button>
              )}
              {person && (
                <>
                  <Button variant="quiet" onClick={() => go(memberPath(person.id, '1:1s'))}>
                    <Users />
                    Prepare 1:1
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() =>
                      create('growth', {
                        category: 'Growth goal',
                        people: [person.id],
                        sourceId: item.id,
                        start: today,
                        title: item.title,
                      })
                    }
                  >
                    <Sprout />
                    Create growth goal
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </Collapse>
    </Panel>
  )
}
