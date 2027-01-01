import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import type { SystemAction } from '../onboarding/JourneySystems'
import { useReadingView } from '../../../readingView'
import { useState } from 'react'
import { ArrowRight, ScanSearch, Plus } from 'lucide-react'
import { ReorderList } from '../../../design-system/ReorderList'
import { KanbanBoard } from '../../../design-system/KanbanBoard'
import {
  Button,
  Checkbox,
  DatePicker,
  EmptyState,
  Initials,
  Notice,
  Panel,
  ProgressBar,
  Select,
  Switcher,
} from '../../../design-system/primitives'
import { DraftDialog } from '../../../design-system/DraftDialog'
import type { RecordItem } from '../../../workspace'
import { displayDay, systemsFor } from '../onboarding/model'
import { memberOverview } from '../roster'
import { PeopleJourney } from '../PeopleJourney'
import {
  defaultTaskOrder,
  taskOrderSchema,
  type DepartureTask,
  departureProgress,
  steps,
  checks,
  phase,
  ready,
  newDeparture,
  pendingSystems,
  type Departure,
} from './model'
import '../onboarding/onboarding.css'
import { RemovalStack } from './RemovalStack'
import type { Verification } from './RemovalDialog'
import { DepartureMessages } from './DepartureMessages'
import { example } from '../../workspace/repository'
import { isContributor } from '../../workspace/identity'
import './offboarding.css'
type Props = {
  items: RecordItem[]
  member?: string
  today: string
  scanStatus: () => void
  go: (path: string) => void
  save: (person: RecordItem) => Promise<void>
}
const icons = [workspaceGlyphs.recurring, workspaceGlyphs.access, workspaceGlyphs.tasks]
type Member = RecordItem & { offboarding: Departure }
export function OffboardingPage({ scanStatus, items, member, today, save, go }: Props) {
  const [completed, show] = useState(false)
  const people = items.filter((r) => r.kind === 'person')
  const available = people.filter((p) => !p.offboarding)
  const plans = people
    .filter((p): p is Member => !!p.offboarding)
    .sort((a, b) => a.offboarding.lastDay.localeCompare(b.offboarding.lastDay))
  const selected = people.find((p) => p.id === member)
  const archived = plans.filter((p) => p.offboarding.completed)
  const active = plans.filter((p) => !p.offboarding.completed)
  const history = member ? !!selected?.offboarding?.completed : completed
  useReadingView({
    page: 'offboarding',
    layout: history ? 'Completed' : 'In progress',
    rows: selected ? [selected] : history ? archived : active,
  })
  const open = (id: string) => go('offboarding/' + id)
  const close = () => go('offboarding')
  return (
    <Panel className="ob-page" aria-label="Offboarding workspace">
      <div className="line ob-line">
        <Switcher
          fit
          label="Offboarding view"
          options={['In progress', 'Completed']}
          value={history ? 'Completed' : 'In progress'}
          onChange={(v) => {
            show(v === 'Completed')
            close()
          }}
        />
        {history && <small>{archived.length} completed</small>}
        <Button
          variant="pill"
          className="end"
          aria-description="Scan onboarding and offboarding in Span Agent"
          onClick={scanStatus}
        >
          <ScanSearch aria-hidden /> Scan status
        </Button>
        {available.length > 0 && (
          <Button variant="primary" onClick={() => open(available[0].id)}>
            <Plus />
            Start offboarding
          </Button>
        )}
      </div>
      {member && !selected && (
        <Notice>
          Team profile unavailable. <Button onClick={close}>Back to board</Button>
        </Notice>
      )}
      {history ? (
        archived.length ? (
          <Panel className="ob-completed">
            {archived.map((p) => (
              <Button key={p.id} className="line" onClick={() => open(p.id)}>
                <Initials name={p.title} />
                {p.title}
                <small className="end">Completed {p.offboarding.completed}</small>
                <ArrowRight />
              </Button>
            ))}
          </Panel>
        ) : (
          <EmptyState>Completed departures will appear here.</EmptyState>
        )
      ) : !active.length ? (
        <EmptyState>
          <h2>No offboarding in progress</h2>
          <small>Start a plan to coordinate handover, review access and record a last day.</small>
          {!available.length && (
            <Button variant="pill" onClick={() => go('team')}>
              View directory
            </Button>
          )}
        </EmptyState>
      ) : (
        <KanbanBoard
          label="Offboarding board"
          columns={steps.map((label, i) => {
            return {
              label,
              icon: <TwoToneIcon {...icons[i]} size="auto" />,
              items: active
                .filter((p) => phase(p, p.offboarding) === i)
                .map((p) => {
                  const plan = p.offboarding
                  const pending = pendingSystems(p, plan)
                  const progress = departureProgress(p, plan)
                  const total = progress.reduce((n, s) => n + s.total, 0)
                  const done = progress.reduce((n, s) => n + s.done, 0)
                  return {
                    id: p.id,
                    label: p.title,
                    content: (
                      <Button
                        className="ob-card"
                        aria-label={'Review offboarding for ' + p.title}
                        onClick={() => open(p.id)}
                      >
                        <span className="line">
                          <Initials name={p.title} />
                          <span>
                            {p.title}
                            <small>{p.role || 'Team member'}</small>
                          </span>
                          <ArrowRight className="end" />
                        </span>
                        <span className="line">
                          <ProgressBar label="Departure progress" value={(100 * done) / total} />
                          <small>
                            {done}/{total}
                          </small>
                        </span>
                        <span className="ob-next">
                          {pending.length
                            ? pending.length +
                              (pending.length === 1 ? ' access check remaining' : ' access checks remaining')
                            : plan.inventory
                              ? 'Access reviewed'
                              : 'Review system list'}
                        </span>
                        <span className="line">
                          <small>{people.find((m) => m.id === plan.owner)?.title ?? 'Me'}</small>
                          <small className="end" data-late={plan.lastDay < today}>
                            Last day {displayDay(plan.lastDay)}
                          </small>
                        </span>
                      </Button>
                    ),
                  }
                }),
            }
          })}
        />
      )}
      {selected && (
        <DepartureDrawer
          key={selected.id}
          person={selected}
          {...{ people, available, items, today, open, save }}
          close={() => {
            show(false)
            close()
          }}
        />
      )}
    </Panel>
  )
}
type DrawerProps = Pick<Props, 'items' | 'today' | 'save'> & {
  person: RecordItem
  people: RecordItem[]
  available: RecordItem[]
  open: (id: string) => void
  close: () => void
}
function DepartureDrawer({ person, people, available, items, today, open, close, save }: DrawerProps) {
  const [draft, edit] = useState<Departure>()
  const [confirm, setConfirm] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [busy, lock] = useState(false)
  const [reviews, setReviews] = useState(new Map<string, Verification>())
  const [systemAction, setSystemAction] = useState<SystemAction>()
  const reviewing = !!systemAction || reviews.size > 0
  // Retain the latest separately saved order and removal evidence alongside draft edits.
  const plan = draft
    ? {
        ...draft,
        taskOrder: person.offboarding?.taskOrder ?? draft.taskOrder,
        removals: person.offboarding?.removals ?? [],
      }
    : (person.offboarding ?? newDeparture())
  function update(next: Departure) {
    setCancel(false)
    setConfirm(false)
    edit(next)
  }
  const starting = !person.offboarding
  const closed = !!plan.completed
  const systems = systemsFor(person)
  const [handover, access, final] = departureProgress(person, plan)
  const { work, owned } = memberOverview(person, items)
  const canComplete = ready(person, plan) && !!plan.lastDay && plan.lastDay <= today
  const action = closed
    ? 'Close'
    : cancel
      ? 'Cancel offboarding'
      : starting
        ? 'Start offboarding'
        : confirm
          ? 'Complete offboarding'
          : 'Save progress'
  function tasks(offset: 0 | 2) {
    const order = plan.taskOrder ?? defaultTaskOrder
    async function reorder(items: DepartureTask[]) {
      const next = order.slice()
      next.splice(offset, 2, ...items)
      const taskOrder = taskOrderSchema.parse(next)
      if (!person.offboarding) return update({ ...plan, taskOrder })
      lock(true)
      try {
        await save({ ...person, offboarding: { ...person.offboarding, taskOrder } })
      } finally {
        lock(false)
      }
    }
    return (
      <div className="departure-tasks">
        <ReorderList
          label={steps[offset] + ' tasks'}
          items={order.slice(offset, offset + 2)}
          itemLabel={(key) => checks[key]}
          onMove={closed || cancel ? undefined : reorder}
          disabled={busy || !!systemAction}
        >
          {(key, _, handle) => (
            <div className="line departure-task">
              {handle}
              {check(key)}
            </div>
          )}
        </ReorderList>
      </div>
    )
  }
  const check = (k: keyof typeof checks) => (
    <div key={k} className="line departure-check">
      <Checkbox
        aria-label={checks[k]}
        checked={plan[k]}
        disabled={starting || closed || (!!systemAction && k === 'inventory')}
        onChange={() => {
          update({ ...plan, [k]: !plan[k] })
        }}
      />
      {checks[k]}
    </div>
  )
  return (
    <DraftDialog
      size="drawer"
      title={starting ? 'Start offboarding' : person.title}
      action={action}
      className="ob-drawer"
      dirty={!!draft || confirm || cancel || reviewing}
      working={busy}
      footerStart={
        reviewing && systemAction !== 'remove'
          ? () => <small>Save or discard system drafts first.</small>
          : undefined
      }
      close={close}
      disabled={
        reviewing ||
        (!closed && !cancel && (!plan.lastDay || (!draft && !confirm) || (confirm && !canComplete)))
      }
      onSave={async () => {
        if (closed) return
        await save({
          ...person,
          offboarding: cancel ? undefined : { ...plan, completed: confirm ? today : '' },
        })
      }}
    >
      {starting && (
        <div className="em-field">
          Team member
          <Select
            label="Team member"
            disabled={!!draft}
            value={person.id}
            options={available.map((p) => ({ label: p.title, value: p.id }))}
            onChange={open}
          />
        </div>
      )}
      {closed ? (
        <Notice>
          Completed {plan.completed} · Last day {plan.lastDay} ·{' '}
          {people.find((p) => p.id === plan.owner)?.title ?? 'Me'}
        </Notice>
      ) : (
        <div className="departure-fields">
          <div className="em-field">
            Last working day
            <DatePicker
              label="Last working day"
              required
              value={plan.lastDay}
              onChange={(lastDay) => {
                update({ ...plan, lastDay })
              }}
            />
          </div>
          <div className="em-field">
            Offboarding owner
            <Select
              label="Offboarding owner"
              value={plan.owner}
              options={[
                { value: '', label: 'Me' },
                ...people
                  .filter((p) => p.id !== person.id && (!p.offboarding?.completed || p.id === plan.owner))
                  .map((p) => ({ value: p.id, label: p.title })),
              ]}
              onChange={(owner) => update({ ...plan, owner })}
            />
          </div>
        </div>
      )}
      {starting && (
        <Notice>
          {systems.length} {systems.length === 1 ? 'system' : 'systems'} will be reviewed. Starting pauses
          onboarding and blocks new grants. Existing permissions stay unchanged.
        </Notice>
      )}
      {!starting && !example && !isContributor && (
        <DepartureMessages
          person={person.id}
          closed={closed}
          disabled={!!draft || confirm || cancel || reviewing}
        />
      )}
      <PeopleJourney
        name="Offboarding"
        stage={phase(person, plan)}
        keepCurrentOpen={confirm}
        stages={[
          {
            ...handover,
            content: (
              <>
                {!closed && (
                  <small>
                    {owned.length} active projects · {work.length} open work items. Transfer ownership
                    separately.
                  </small>
                )}
                {tasks(0)}
              </>
            ),
          },
          {
            ...access,
            content: (
              <>
                {check('inventory')}
                <RemovalStack
                  {...{
                    person,
                    people,
                    systems,
                    today,
                    plan,
                    busy,
                    lock,
                    save,
                    systemAction,
                    setSystemAction,
                  }}
                  onListChanged={() => {
                    setConfirm(false)
                    edit((current) => (current ? { ...current, inventory: false } : current))
                  }}
                  readOnly={starting || cancel}
                  drafts={reviews}
                  edit={setReviews}
                />
              </>
            ),
          },
          {
            ...final,
            content: (
              <>
                {tasks(2)}
                {!closed &&
                  !starting &&
                  (canComplete ? (
                    <div className="line departure-check">
                      <Checkbox
                        aria-label="Confirm departure"
                        checked={confirm}
                        onChange={() => {
                          setCancel(false)
                          setConfirm(!confirm)
                        }}
                      />
                      Confirm departure and remove from the active directory. The profile and history stay
                      available.
                    </div>
                  ) : (
                    <small>Finish all checks and confirm on or after the last working day.</small>
                  ))}
              </>
            ),
          },
        ]}
      />
      {!starting && !closed && !draft && !reviewing && !confirm && !plan.removals.length && (
        <div className="line departure-check">
          <Checkbox
            aria-label="Cancel this plan"
            checked={cancel}
            onChange={() => {
              setConfirm(false)
              setCancel(!cancel)
            }}
          />
          Cancel this plan. This won’t restore any permissions.
        </div>
      )}
    </DraftDialog>
  )
}
