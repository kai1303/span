import { Field, Input, Select } from '../../design-system/primitives'
import type { FieldProps } from '../contracts'

export function Fields({ item, update }: FieldProps) {
  if (item.kind === 'stakeholder')
    return (
      <>
        <Field className="em-field">
          Role or team
          <Input
            value={item.role ?? ''}
            placeholder="VP of Product"
            onChange={(e) => update({ role: e.target.value })}
          />
        </Field>
        <Field className="em-field">
          Communication plan
          <Input
            value={item.communication ?? ''}
            placeholder="Weekly project update"
            onChange={(e) => update({ communication: e.target.value })}
          />
        </Field>
        {(['power', 'interest'] as const).map((key) => (
          <div key={key} className="em-field">
            {key === 'power' ? 'Power' : 'Interest'}
            <Select
              label={key === 'power' ? 'Power' : 'Interest'}
              value={item[key] ?? ''}
              options={[
                { value: '', label: 'Unassessed' },
                ...['High', 'Low'].map((value) => ({ value, label: value })),
              ]}
              onChange={(value) => update({ [key]: value || undefined })}
            />
          </div>
        ))}
      </>
    )

  if (item.kind === 'decision')
    return (
      <>
        <div className="em-field">
          Decision process
          <Select
            label="Decision process"
            value={item.category ?? ''}
            options={[
              { value: '', label: 'Unspecified' },
              ...['Owner decides', 'Consensus', 'Escalation'].map((value) => ({ value, label: value })),
            ]}
            onChange={(category) => update({ category })}
          />
        </div>
        <Field className="em-field em-wide">
          Decision rationale
          <Input
            placeholder="Why this option? What trade-off did we accept?"
            value={item.rationale ?? ''}
            onChange={(e) => update({ rationale: e.target.value })}
          />
        </Field>
      </>
    )
  if (item.kind === 'commitment')
    return (
      <div className="em-field">
        Delivery confidence
        <Select
          label="Delivery confidence"
          value={item.health ?? ''}
          options={[
            { value: '', label: 'Unassessed' },
            ...['On track', 'At risk', 'Blocked'].map((value) => ({ value, label: value })),
          ]}
          onChange={(health) => update({ health })}
        />
      </div>
    )
  return null
}
