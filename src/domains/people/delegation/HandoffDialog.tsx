import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { moveDay } from '../../../design-system/dates'
import {
  Button,
  DatePicker,
  Field,
  Initials,
  Modal,
  Select,
  TextArea,
} from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { endDate, hours } from '../../delivery/capacity/model'
import { levels, type Responsibility } from './model'
import { compareOwners, handoff, handoffPlans, type ExamplePlan, type Handoff } from './handoff'

type Props = {
  row: Responsibility
  today: string
  items: RecordItem[]
  examplePlan?: ExamplePlan
  save: (item: RecordItem) => Promise<void>
  close: () => void
  addPerson: () => void
}

export function HandoffDialog({ row, items, today, examplePlan, close, save, addPerson }: Props) {
  const { item, person } = row
  const plans = useMemo(() => handoffPlans(items, today, examplePlan), [items, today, examplePlan])
  const [selected, select] = useState(plans[0]?.id)
  const scenario = plans.find((p) => p.id === selected) ?? plans[0]
  const plan = scenario?.plan
  const { choices, incomplete } = useMemo(() => compareOwners(items, item, plan), [items, item, plan])
  const [change, set] = useState<Handoff>({
    owner: '',
    autonomy: item.autonomy === 'Approval required' ? 'Approval required' : 'Review required',
    target: item.target > today ? item.target : moveDay(today, 7),
    note: '',
  })
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  async function submit() {
    if (busy) return
    wait(true)
    try {
      await save(handoff(item, items, change, today, Date.now()))
      close()
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  return (
    <Modal
      title="Hand off responsibility"
      onClose={close}
      busy={busy}
      footer={
        <>
          <Button variant="quiet" disabled={busy} onClick={close}>
            Cancel
          </Button>
          {choices.length ? (
            <Button variant="primary" form="dg-handoff" type="submit" disabled={busy || !change.owner}>
              {busy ? 'Saving…' : 'Confirm handoff'}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => {
                close()
                addPerson()
              }}
            >
              Add team member
            </Button>
          )}
        </>
      }
    >
      <form
        id="dg-handoff"
        className="dg-review"
        inert={busy}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div>
          <strong>{item.title}</strong>
          <small>
            Currently owned by {person?.title ?? 'me'} · {item.execution}
          </small>
        </div>
        {!choices.length ? (
          <small>Add another active team member to take on this responsibility.</small>
        ) : (
          <>
            {plan ? (
              <div>
                <div className="line dg-scenario">
                  <Select
                    label="Capacity scenario"
                    value={scenario.id}
                    options={plans.map(({ id, title }) => ({ value: id, label: title }))}
                    onChange={select}
                  />
                  <small>
                    {plan.start} – {endDate(plan)}
                  </small>
                </div>
                <small role="status">
                  {incomplete
                    ? 'Incomplete plan. Hours include only known assignments and estimates.'
                    : 'Hours cover the full planning window, including human review.'}
                </small>
              </div>
            ) : (
              <small>Save a current or upcoming scenario in Capacity planning to compare hours.</small>
            )}
            <div>
              <strong>New owner</strong>
              <div className="dg-choices" role="group" aria-label="New owner">
                {choices.map(({ person: p, count, load }) => {
                  const over = load && load.remaining < -1e-8
                  const checked = change.owner === p.id
                  return (
                    <Button
                      key={p.id}
                      type="button"
                      className="dg-choice"
                      aria-pressed={checked}
                      onClick={() => set({ ...change, owner: p.id })}
                    >
                      <Initials name={p.title} />
                      <span>
                        {p.title}
                        <small>
                          {count} active {count === 1 ? 'responsibility' : 'responsibilities'}
                        </small>
                      </span>
                      <span className="dg-room" data-over={over}>
                        {load ? (
                          <>
                            {over
                              ? hours(-load.remaining) + ' over'
                              : incomplete
                                ? 'Partial estimate'
                                : hours(load.remaining) + ' left'}
                            <small>
                              {hours(load.load)} of {hours(load.available)} planned
                            </small>
                          </>
                        ) : plan ? (
                          'Outside plan'
                        ) : (
                          'No plan'
                        )}
                      </span>
                      {checked && <Check aria-hidden="true" />}
                    </Button>
                  )
                })}
              </div>
            </div>
            <div className="em-fields">
              <div className="em-field">
                Autonomy
                <Select
                  label="Autonomy"
                  options={levels.map((value) => ({ value, label: value }))}
                  value={change.autonomy}
                  onChange={(autonomy) => set({ ...change, autonomy })}
                />
              </div>
              <div className="em-field">
                Next review
                <DatePicker
                  label="Next review"
                  required
                  min={moveDay(today, 1)}
                  value={change.target}
                  onChange={(target) => set({ ...change, target })}
                />
              </div>
            </div>
            <Field className="em-field">
              Handoff note
              <TextArea
                rows={3}
                maxLength={8500}
                placeholder="What should the new owner take on first?"
                value={change.note}
                onChange={(e) => set({ ...change, note: e.target.value })}
              />
            </Field>
            <small>
              Linked work and planned hours stay unchanged.
              {item.nextStep && ' This clears the current next step.'}
            </small>
            {error && <div role="alert">{error}</div>}
          </>
        )}
      </form>
    </Modal>
  )
}
