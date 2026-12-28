import { ReorderList } from '../../../design-system/ReorderList'
import { RemovalDialog } from '../offboarding/RemovalDialog'
import type { Departure } from '../offboarding/model'
import { isContributor } from '../../workspace/identity'
import { AccessEditor } from './AccessEditor'
import { useEffect, useRef, useId, useState, type ReactNode } from 'react'
import { Check, ChevronRight, Plus } from 'lucide-react'
import { Anchor, Button, Collapse, EmptyState, Notice, Pill } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { displayDay, due, stages, systemList, systemsFor, withSystems, type Plan, type Task } from './model'
import { SystemIcon } from './SystemIcon'
import './onboarding.css'

type Props = {
  person: RecordItem
  people: RecordItem[]
  today: string
  save: (row: RecordItem) => Promise<void>
}
export function MemberAccess({ person, people, today, save }: Props) {
  const [index, edit] = useState<number>()
  const systems = systemsFor(person)
  const plan = person.onboarding
  const departure = person.offboarding
  const open = !departure && plan && plan.stage < stages.length
  async function store(task: Task) {
    const next = systems.slice()
    next[index!] = task
    if (!systemList.safeParse(next).success)
      throw Error('Give each system a unique name and check its details.')
    const row = withSystems(person, next)
    if (departure) row.offboarding = { ...departure, inventory: false }
    await save(row)
  }
  return (
    <div className="ob-access">
      <div className="line ob-line">
        {open && <Anchor href={'#/onboarding/' + person.id}>View onboarding</Anchor>}
        {!isContributor && (
          <Anchor href={'#/offboarding/' + person.id}>
            {departure ? 'View offboarding' : 'Start offboarding'}
          </Anchor>
        )}
        {!departure?.completed && (
          <Button
            className="end"
            variant="pill"
            disabled={systems.length >= 20}
            onClick={() => edit(systems.length)}
          >
            <Plus />
            Add system
          </Button>
        )}
      </div>
      {departure && (
        <Notice>
          {departure.completed
            ? 'Offboarding completed ' + departure.completed
            : 'Offboarding · Last day ' +
              departure.lastDay +
              ' · Review each membership separately. New grants are blocked.'}
        </Notice>
      )}
      {systems.length ? (
        <SystemRows departure={departure} plan={plan} {...{ systems, people, edit }} />
      ) : (
        <EmptyState>
          {departure
            ? 'No systems recorded for this profile.'
            : 'Add a system to track who manages access and when it was verified.'}
        </EmptyState>
      )}
      {!departure && (
        <small>
          Saving details keeps a record in Span. Connected systems require a membership check and explicit
          approval to grant access.
        </small>
      )}
      {index !== undefined && departure && systems[index] ? (
        <RemovalDialog {...{ person, today, save }} task={systems[index]} close={() => edit(undefined)} />
      ) : (
        index !== undefined && (
          <AccessEditor
            key={index}
            task={systems[index]}
            {...{ people, today, store, person }}
            schedule={!!plan && plan.stage <= 1}
            close={() => edit(undefined)}
          />
        )
      )}
    </div>
  )
}

export function SystemRows({
  systems,
  departure,
  people,
  edit,
  reorder,
  inline,
  action,
  children,
  plan,
}: {
  departure?: Departure
  systems: Task[]
  people: RecordItem[]
  reorder?: (items: Task[]) => Promise<void>
  edit?: (index: number) => void
  action?: ReactNode
  children?: ReactNode
  inline?: {
    open?: string
    locked?: boolean
    drafts: string[]
    preview?: Map<string, Task>
    render: (task: Task) => ReactNode
  }
  plan?: Plan
}) {
  const id = useId()
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (inline?.open) active.current?.focus()
  }, [inline?.open])
  const verified = systems.filter((t) => t.access?.status === 'Verified').length
  const remaining = systems.filter((t) => !t.done).length
  const skipped = systems.length - remaining - verified
  return (
    <div className="ob-tasks ob-systems">
      <div className="line ob-line">
        <h3>
          {systems.length} {systems.length === 1 ? 'system' : 'systems'}
        </h3>
        <small>
          {departure ? (
            departure.removals.length +
            ' reviewed · ' +
            (systems.length - departure.removals.length) +
            ' pending'
          ) : (
            <>
              {verified} verified · {remaining} pending{skipped ? ' · ' + skipped + ' not required' : ''}
            </>
          )}
        </small>
        {action}
      </div>
      {children}
      {systems.length > 0 && (
        <div className="ob-system-list">
          <div className="ob-system-head" aria-hidden="true">
            <span>System</span>
            <span>Access level</span>
            <span>Owner</span>
            <span>Date</span>
            <span>Status</span>
          </div>
          <ReorderList
            label="Systems"
            items={systems}
            itemLabel={(task) => task.title}
            onMove={reorder}
            disabled={inline?.locked}
          >
            {(task, i, handle) => {
              const preview = inline?.preview?.get(task.title) ?? task
              const a = preview.access!
              const owner = people.find((p) => p.id === preview.owner)?.title ?? 'Unassigned'
              const deadline = plan?.start && plan.stage <= 1 && !preview.done ? due(plan, preview) : ''
              const removal = departure?.removals.find((r) => r.system === task.title)
              const expanded = inline && inline.open === task.title
              const status = inline?.drafts.includes(task.title)
                ? 'Draft'
                : departure
                  ? (removal?.outcome ?? 'Review')
                  : a.status
              const verified = !!removal || status === 'Verified'
              const skipped = a.status === 'Not required'
              const detail = skipped ? a.note : a.level
              const date = departure
                ? removal
                  ? displayDay(removal.date)
                  : ''
                : a.date
                  ? displayDay(a.date)
                  : deadline
                    ? 'Due ' + displayDay(deadline)
                    : ''
              const content = (
                <>
                  <SystemIcon title={a.binding?.provider ?? task.title} />
                  <span className="ob-system-name">
                    <span className="ob-system-title">
                      {task.title}
                      {date && <small className="ob-inline-date">{date}</small>}
                    </span>
                    {a.binding && !skipped && <small className="ob-system-reason">{a.binding.target}</small>}
                    {skipped && <small className="ob-system-reason">{a.note}</small>}
                    <small className="ob-system-summary">
                      {owner}
                      {detail && ' · ' + detail}
                    </small>
                  </span>
                  <span className="ob-system-level">{skipped ? '—' : a.level || 'Unspecified'}</span>
                  <span className="ob-system-owner">{owner}</span>
                  <span className="ob-system-date">{date || '—'}</span>
                  <span className="ob-system-state">
                    <Pill tone={verified ? 'positive' : 'neutral'}>
                      {verified && <Check aria-hidden />}
                      {status}
                    </Pill>
                  </span>
                  {edit && <ChevronRight aria-hidden />}
                </>
              )
              return (
                <>
                  <div className="ob-system-row">
                    {handle}
                    {edit ? (
                      <Button
                        ref={expanded ? active : undefined}
                        className="line ob-system"
                        aria-label={(departure ? 'Review removal for ' : 'Edit access for ') + task.title}
                        aria-description={[owner, detail, status, date].filter(Boolean).join(', ')}
                        disabled={inline?.locked}
                        aria-expanded={expanded}
                        aria-controls={inline && id + '-' + i}
                        onClick={() => edit(i)}
                      >
                        {content}
                      </Button>
                    ) : (
                      <div className="line ob-system">{content}</div>
                    )}
                  </div>
                  {inline && (
                    <div id={id + '-' + i}>
                      <Collapse open={!!expanded}>{expanded && inline.render(task)}</Collapse>
                    </div>
                  )}
                </>
              )
            }}
          </ReorderList>
        </div>
      )}
    </div>
  )
}
