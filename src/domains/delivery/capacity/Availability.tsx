import { useState } from 'react'
import { Button, Checkbox, Field, Input, Modal } from '../../../design-system/primitives'
import { people, type CapacityPlan } from './model'
import type { RecordItem } from '../../../workspace'

type Props = {
  items: RecordItem[]
  plan: CapacityPlan
  apply: (plan: CapacityPlan) => void
  close: () => void
}

export function Availability({ items, plan, apply, close }: Props) {
  const [settings, change] = useState(() =>
    people(items).map((person) => {
      const member = plan.team.find((r) => r.id === person.id)
      return { person, include: !!member, support: String(member?.support ?? 0) }
    }),
  )
  const [buffer, set] = useState(String(plan.buffer))
  return (
    <Modal
      title="Team availability"
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="cap-settings">
            Apply availability
          </Button>
        </>
      }
    >
      <form
        id="cap-settings"
        className="cap-editor"
        onSubmit={(e) => {
          e.preventDefault()
          const team = settings
            .filter((r) => r.include)
            .map((r) => ({ id: r.person.id, support: Number(r.support) }))
          apply({ ...plan, team, buffer: Number(buffer) })
        }}
      >
        <small>
          Monday to Friday, 09:00–17:00 local time. Leave and linked meetings come from Span. Overlapping
          meetings count once.
        </small>
        <div className="line">
          Include in plan <small className="end">On-call & support (h)</small>
        </div>
        {settings.map((r, i) => {
          const update = (patch: Partial<typeof r>) =>
            change(settings.map((other, j) => (i === j ? { ...r, ...patch } : other)))
          return (
            <div className="line cap-support" key={r.person.id}>
              <Field className="line">
                <Checkbox checked={r.include} onChange={() => update({ include: !r.include })} />
                {r.person.title}
              </Field>
              <Input
                className="end"
                type="number"
                required
                min={0}
                max={10000}
                step="any"
                disabled={!r.include}
                aria-label={r.person.title + ' support hours'}
                value={r.support}
                onChange={(e) => update({ support: e.target.value })}
              />
            </div>
          )
        })}
        <Field className="em-field">
          Unplanned work (%)
          <Input
            type="number"
            required
            min={0}
            max={100}
            step="any"
            value={buffer}
            onChange={(e) => set(e.target.value)}
          />
        </Field>
        <small>
          Reserve a percentage of the hours left after leave, meetings and support for unexpected work.
        </small>
      </form>
    </Modal>
  )
}
