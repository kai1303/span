import { useMemo, useState } from 'react'
import { Save } from 'lucide-react'
import {
  Button,
  DatePicker,
  Field,
  Input,
  Modal,
  Notice,
  Select,
  Switcher,
} from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { endDate, forecast, newPlan, snapshot, type CapacityPlan, type Estimate } from './model'
import { Availability } from './Availability'
import { Scope } from './Scope'
import { Summary } from './Summary'
import './capacity.css'

type Props = SummaryProps & {
  save: (record: RecordItem) => Promise<void>
  exampleHistory?: Estimate[]
  examplePlan?: (items: RecordItem[], today: string) => CapacityPlan
}

export function CapacityPage({ items, today, save, open, create, examplePlan, exampleHistory }: Props) {
  const saved = items
    .filter((r) => r.kind === 'report' && r.capacityPlan)
    .sort((a, b) => b.updated - a.updated)
  const [source, choose] = useState(saved[0]?.id ?? (examplePlan ? 'demo' : ''))
  const [plan, set] = useState(() => saved[0]?.capacityPlan ?? (examplePlan ?? newPlan)(items, today))
  const [dirty, mark] = useState(false)
  const [dialog, show] = useState<'availability' | 'save' | 'replace'>()
  const [next, pick] = useState('')
  const [title, name] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const data = useMemo(() => forecast(items, plan), [items, plan])
  const close = () => show(undefined)
  const update = (value: CapacityPlan) => {
    set(value)
    mark(true)
    close()
  }
  const load = (id: string) => {
    choose(id)
    set(
      saved.find((r) => r.id === id)?.capacityPlan ??
        (id === 'demo' && examplePlan ? examplePlan(items, today) : newPlan(items, today)),
    )
    mark(false)
    close()
  }
  async function submit() {
    if (!title.trim() || busy) return
    wait(true)
    try {
      const record = snapshot(plan, data, title)
      await save(record)
      choose(record.id)
      set(record.capacityPlan)
      mark(false)
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const choices = [
    { value: '', label: 'New scenario' },
    ...(examplePlan ? [{ value: 'demo', label: 'Example sprint' }] : []),
    ...saved.map((r) => ({ value: r.id, label: r.title })),
  ]
  return (
    <div className="cap">
      <div className="line cap-wrap cap-tools">
        <Select
          label="Scenario"
          value={source}
          options={choices}
          onChange={(id) => {
            if (dirty) {
              pick(id)
              show('replace')
            } else load(id)
          }}
        />
        {dirty && <small>Unsaved</small>}
        <Button
          variant="primary"
          className="end"
          onClick={() => {
            name('Sprint · ' + plan.start)
            fail('')
            show('save')
          }}
        >
          <Save />
          Save scenario
        </Button>
      </div>
      <div className="line cap-wrap cap-dates">
        <DatePicker
          label="Start date"
          value={plan.start}
          required
          onChange={(start) => update({ ...plan, start })}
        />
        <small>through {endDate(plan)}</small>
        <Switcher
          className="end"
          label="Planning window"
          options={[1, 2, 4] as const}
          value={plan.weeks}
          optionLabel={(w) => (w === 1 ? '1 week' : w + ' weeks')}
          onChange={(weeks) => update({ ...plan, weeks })}
        />
      </div>
      {(!!data.stale || data.members.length !== plan.team.length) && (
        <Notice role="status">
          Closed or unavailable records are excluded. Check scope and availability before saving a copy.
        </Notice>
      )}
      <Summary data={data} configure={() => show('availability')} addPerson={() => create('person')} />
      <Scope
        exampleHistory={exampleHistory}
        key={source}
        items={items}
        plan={plan}
        data={data}
        update={update}
        open={open}
      />
      {dialog === 'availability' && <Availability plan={plan} items={items} apply={update} close={close} />}
      {dialog === 'replace' && (
        <Modal
          title="Discard scenario changes?"
          size="compact"
          onClose={close}
          footer={
            <>
              <Button variant="quiet" onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => load(next)}>
                Discard changes
              </Button>
            </>
          }
        >
          Switching scenarios will discard unsaved changes.
        </Modal>
      )}
      {dialog === 'save' && (
        <Modal
          title="Save scenario"
          size="compact"
          busy={busy}
          onClose={close}
          footer={
            <>
              <Button variant="quiet" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" form="cap-save" disabled={!title.trim() || busy}>
                {busy ? 'Saving…' : 'Save copy'}
              </Button>
            </>
          }
        >
          <form
            className="cap-editor"
            id="cap-save"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <Field className="em-field">
              Scenario name
              <Input required maxLength={500} value={title} onChange={(e) => name(e.target.value)} />
            </Field>
            <small>
              Save a new report with these estimates. Reopening uses the latest team calendar and open work.
              Task assignments stay unchanged.
            </small>
            {error && <span role="alert">{error}</span>}
          </form>
        </Modal>
      )}
    </div>
  )
}
