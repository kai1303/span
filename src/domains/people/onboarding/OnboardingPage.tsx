import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useReadingView } from '../../../readingView'
import { useState } from 'react'
import { ArrowRight, ScanSearch, Layers, Plus } from 'lucide-react'
import { KanbanBoard } from '../../../design-system/KanbanBoard'
import {
  Button,
  Dropdown,
  EmptyState,
  Initials,
  Notice,
  Panel,
  ProgressBar,
  Switcher,
  Tooltip,
} from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { PlanDrawer } from './PlanDrawer'
import { displayDay, due, initialPlan, planFor, nextTask, stages, type Plan } from './model'
import './onboarding.css'

type Props = {
  people: RecordItem[]
  positions: RecordItem[]
  hires: Set<string>
  member?: string
  today: string
  save: (record: RecordItem) => Promise<void>
  scanStatus: () => void
  go: (path: string) => void
}
const icons = [
  workspaceGlyphs.explorer,
  workspaceGlyphs.access,
  workspaceGlyphs.away,
  workspaceGlyphs.calendar,
  workspaceGlyphs.time,
  workspaceGlyphs.scheduled,
]
type Member = RecordItem & { onboarding: Plan }
export function OnboardingPage({ scanStatus, people, positions, hires, member, today, save, go }: Props) {
  const [view, show] = useState('In progress')
  const [settings, setup] = useState<number>()
  const [enrolling, enroll] = useState(false)
  const [message, report] = useState('')
  const plans: Member[] = people
    .filter((p) => !p.offboarding && (p.onboarding || hires.has(p.id)))
    .map((p) => ({ ...p, onboarding: planFor(p) }))
  const eligible = people.filter((p) => !p.offboarding && !p.onboarding && !hires.has(p.id))
  const current = plans.filter((p) => p.onboarding.stage < stages.length)
  const completed = plans.filter((p) => p.onboarding.stage === stages.length)
  const selected = current.find((p) => p.id === member)
  const complete = completed.find((p) => p.id === member)
  const active = view === 'Confirmed hires' || !!complete
  const memberPlan = selected ?? complete
  useReadingView({
    page: 'onboarding',
    layout: active ? 'Confirmed hires' : 'In progress',
    rows: memberPlan ? [memberPlan] : active ? completed : current,
  })
  const open = (id: string) => {
    report('')
    go('onboarding/' + id)
  }
  const close = () => {
    setup(undefined)
    enroll(false)
    if (member) go('onboarding')
  }
  function move(id: string, to: number) {
    const row = current.find((p) => p.id === id)
    if (!row) return
    if (to !== row.onboarding.stage + 1)
      return report('Move one stage at a time. Open the card to review the current checklist.')
    open(id)
  }
  return (
    <Panel className="ob-page" aria-label="Onboarding workspace">
      <div className="line ob-line">
        <Switcher
          fit
          label="Onboarding view"
          options={['In progress', 'Confirmed hires']}
          value={active ? 'Confirmed hires' : 'In progress'}
          onChange={(value) => {
            close()
            show(value)
            report('')
          }}
        />
        {active && <small>{completed.length} confirmed</small>}
        <Button
          variant="pill"
          className="end"
          aria-description="Scan onboarding and offboarding in Span Agent"
          onClick={scanStatus}
        >
          <ScanSearch aria-hidden /> Scan status
        </Button>
        {eligible.length > 0 && (
          <Button variant="primary" onClick={() => enroll(true)}>
            <Plus />
            Start onboarding
          </Button>
        )}
      </div>
      {message && <Notice role="alert">{message}</Notice>}
      {member && !selected && !complete && (
        <Notice>
          Onboarding plan unavailable. <Button onClick={close}>Back to onboarding</Button>
        </Notice>
      )}
      {active ? (
        completed.length ? (
          <Panel className="ob-completed">
            {completed.map((p) => (
              <Button key={p.id} className="line" onClick={() => go('team/' + p.id)}>
                <Initials name={p.title} />
                {p.title}
                <small>{p.role}</small>
                <small className="end">Started {displayDay(p.onboarding.start)}</small>
                <ArrowRight />
              </Button>
            ))}
          </Panel>
        ) : (
          <EmptyState>Confirmed hires will appear here after probation review.</EmptyState>
        )
      ) : !current.length ? (
        <EmptyState>
          <h2>No onboarding in progress</h2>
          <small>Accepted offers automatically start an onboarding plan.</small>
          {positions.length ? (
            <Dropdown
              label="Edit position checklists"
              className="pill"
              trigger={
                <>
                  <Layers /> Edit position checklists
                </>
              }
              options={stages.map((label, step) => ({ label, value: String(step) }))}
              onSelect={(step) => setup(Number(step))}
            />
          ) : (
            <Button variant="pill" onClick={() => go('hiring?view=positions')}>
              Set up positions in Hiring <ArrowRight />
            </Button>
          )}
        </EmptyState>
      ) : (
        <KanbanBoard
          label="Onboarding board"
          onMove={move}
          columns={stages.map((label, step) => {
            const counts = (positions.length ? positions : [undefined]).map(
              (p) => (p?.onboarding ?? initialPlan()).lists[step].length,
            )
            const min = Math.min(...counts),
              max = Math.max(...counts)
            const hint = positions.length
              ? (min === max ? min : min + '–' + max) +
                (max === 1 ? ' task' : ' tasks') +
                (positions.length > 1 ? ' per position' : ' for ' + positions[0].title)
              : 'Create a position in Hiring to edit checklists'
            return {
              label,
              icon: <TwoToneIcon {...icons[step]} size="auto" />,
              action: (
                <Tooltip
                  hint={hint}
                  className="end ob-settings"
                  aria-label={label + ' checklist · ' + hint}
                  onClick={() => (positions.length ? setup(step) : go('hiring?view=positions'))}
                >
                  <Layers />
                </Tooltip>
              ),
              items: current
                .filter((r) => r.onboarding.stage === step)
                .map((p) => {
                  const plan = p.onboarding
                  const list = plan.lists[step]
                  const done = list.filter((t) => t.done).length
                  const task = nextTask(plan)
                  const deadline = task && due(plan, task)
                  const owner = people.find((r) => r.id === task?.owner)
                  return {
                    id: p.id,
                    label: p.title,
                    content: (
                      <Button
                        className="ob-card"
                        aria-label={'Open onboarding for ' + p.title}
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
                          <ProgressBar
                            label={label + ' progress'}
                            value={list.length ? (100 * done) / list.length : 100}
                          />
                          <small>{list.length ? done + '/' + list.length : 'No systems'}</small>
                        </span>
                        <span className="ob-next">
                          {task?.title ?? (step === 5 ? 'Review decision' : 'Ready to advance')}
                        </span>
                        <span className="line">
                          <small>{task ? owner?.title || 'Unassigned' : label}</small>
                          <small className="end" data-late={!!deadline && deadline < today}>
                            {deadline
                              ? displayDay(deadline)
                              : plan.start
                                ? 'Starts ' + displayDay(plan.start)
                                : 'Set start date'}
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
      {settings !== undefined && (
        <PlanDrawer options={positions} step={settings} {...{ today, people, save, close }} />
      )}
      {selected && (
        <PlanDrawer
          key={selected.id}
          options={[selected]}
          step={selected.onboarding.stage}
          {...{ today, people, save, close }}
        />
      )}
      {enrolling && eligible.length > 0 && (
        <PlanDrawer
          enrolling
          options={eligible}
          step={0}
          {...{ today, people, close }}
          save={async (row) => {
            await save(row)
            show('In progress')
          }}
        />
      )}
    </Panel>
  )
}
