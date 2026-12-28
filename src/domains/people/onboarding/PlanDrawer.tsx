import type { SystemAction } from './JourneySystems'
import { useState } from 'react'
import { DraftDialog } from '../../../design-system/DraftDialog'
import { DatePicker, Notice, Select, Switcher } from '../../../design-system/primitives'
import { moveDay } from '../../../design-system/dates'
import type { RecordItem } from '../../../workspace'
import { AccessStack } from './AccessStack'
import { OnboardingJourney } from './OnboardingJourney'
import { Checklist } from './Checklist'
import { stages, advance, canAdvance, extend, planFor, onboardingSchema, type Plan, type Task } from './model'

type Props = {
  options: RecordItem[]
  people: RecordItem[]
  step: number
  today: string
  save: (r: RecordItem) => Promise<void>
  close: () => void
  enrolling?: boolean
}
export function PlanDrawer({ options, people, step, today, save, close, enrolling }: Props) {
  const [selected, choose] = useState(options[0].id)
  const row = options.find((option) => option.id === selected) ?? options[0]
  const [busy, lock] = useState(false)
  const [drafts, setDrafts] = useState(new Map<string, Task>())
  const [systemAction, setSystemAction] = useState<SystemAction>()
  const editingAccess = !!systemAction || drafts.size > 0
  const [draft, edit] = useState<Plan>()
  const [resized, markResized] = useState(false)
  const [decision, decide] = useState('Pending')
  const [review, setReview] = useState('')
  const template = row.kind === 'position'
  const saved = planFor(row)
  // Access changes save independently of the start date and other stage checklists.
  const plan =
    draft && !template && !enrolling
      ? { ...draft, lists: draft.lists.map((list, i) => (i === 1 ? saved.lists[1] : list)) }
      : (draft ?? saved)
  const last = !template && step === stages.length - 1
  const moving = !template && canAdvance(plan) && (!last || decision === 'Confirm')
  const extending = last && decision === 'Extend'
  const action = template
    ? 'Save checklist'
    : enrolling
      ? 'Start onboarding'
      : extending
        ? 'Extend probation'
        : moving
          ? last
            ? 'Confirm employment'
            : 'Move to ' + stages[step + 1]
          : 'Save progress'
  async function submit() {
    if (!onboardingSchema.safeParse(plan).success)
      throw Error('Check task names, dates and day offsets in this checklist.')
    const onboarding = extending ? extend(plan, review, today) : moving && !enrolling ? advance(plan) : plan
    await save({ ...row, systemAccess: undefined, onboarding })
  }
  function withTasks(source: Plan, stage: number, tasks: Task[]) {
    return { ...source, lists: source.lists.map((list, i) => (i === stage ? tasks : list)) }
  }
  async function reorder(stage: number, tasks: Task[]) {
    // New or removed tasks only exist in the draft until the checklist is saved.
    if (template || enrolling || (stage === step && resized)) {
      edit(withTasks(plan, stage, tasks))
      return
    }
    // Apply the same permutation to the stored rows without committing draft fields or advancing.
    const stored = tasks.map((task) => saved.lists[stage][plan.lists[stage].indexOf(task)])
    lock(true)
    try {
      await save({ ...row, systemAccess: undefined, onboarding: withTasks(saved, stage, stored) })
      if (draft) edit(withTasks(plan, stage, tasks))
    } finally {
      lock(false)
    }
  }
  const checklist = (
    <Checklist
      key={row.id}
      {...{ people, plan, template, reorder }}
      stage={step}
      change={(tasks) => {
        if (tasks.length !== plan.lists[step].length) markResized(true)
        edit(withTasks(plan, step, tasks))
      }}
    />
  )
  return (
    <DraftDialog
      size="drawer"
      title={template ? stages[step] + ' checklist' : enrolling ? 'Start onboarding' : row.title}
      className="ob-drawer"
      action={action}
      close={close}
      onSave={submit}
      dirty={!!draft || decision !== 'Pending' || editingAccess}
      working={busy}
      footerStart={
        editingAccess && systemAction !== 'remove'
          ? () => <small>Save or discard access drafts first.</small>
          : undefined
      }
      disabled={
        editingAccess ||
        (!draft && !moving && !extending && !enrolling) ||
        (last && decision === 'Confirm' && !moving)
      }
    >
      {options.length > 1 ? (
        <Select
          label={template ? 'Position' : 'Team member'}
          options={options.map((o) => ({ value: o.id, label: o.title }))}
          value={row.id}
          disabled={!!draft}
          onChange={choose}
        />
      ) : template || enrolling ? (
        <h3>{row.title}</h3>
      ) : null}
      {template ? (
        <>
          <small>Used for future hires in this position. Current plans keep their own checklists.</small>
          {checklist}
        </>
      ) : (
        <>
          <div className="line ob-line ob-plan-info">
            <div className="em-field">
              Start date
              <DatePicker
                label="Start date"
                required={step > 0}
                value={plan.start}
                onChange={(start) => edit({ ...plan, start })}
              />
            </div>
          </div>
          {!plan.start && <small>Set a start date to calculate deadlines and advance to access setup.</small>}
          <OnboardingJourney
            key={row.id}
            {...{ plan, people, reorder }}
            access={
              !enrolling &&
              row.onboarding && (
                <>
                  <AccessStack
                    person={row}
                    edit={setDrafts}
                    {...{ people, plan, today, save, busy, lock, drafts, systemAction, setSystemAction }}
                  />
                  {step === 1 && !moving && (
                    <small>
                      Verify each system or record why it isn’t required before moving to First day.
                    </small>
                  )}
                </>
              )
            }
            keepCurrentOpen={(!!draft && !onboardingSchema.safeParse(plan).success) || (extending && !review)}
          >
            {checklist}
            {last && (
              <>
                <h3>Probation decision</h3>
                <Switcher
                  fit
                  label="Probation decision"
                  options={['Pending', 'Confirm', 'Extend']}
                  value={decision}
                  onChange={decide}
                />
                {decision === 'Confirm' && (
                  <Notice>
                    {moving
                      ? 'Confirming completes onboarding and moves this person to Active employees.'
                      : 'Finish the checklist to confirm employment.'}
                  </Notice>
                )}
                {extending && (
                  <>
                    <div className="em-field">
                      Next review date
                      <DatePicker
                        label="Next review date"
                        min={moveDay(
                          [today, plan.review, ...plan.lists[step].map((t) => moveDay(plan.start, t.offset))]
                            .sort()
                            .at(-1)!,
                          1,
                        )}
                        value={review}
                        required
                        onChange={setReview}
                      />
                    </div>
                    <small>
                      The probation checklist will reopen with deadlines shifted to the next review.
                    </small>
                  </>
                )}
              </>
            )}
          </OnboardingJourney>
        </>
      )}
    </DraftDialog>
  )
}
