import { DelegationFields } from './delegation/Fields'
import { Field, Input, Select } from '../../design-system/primitives'
import type { FieldProps } from '../contracts'
import { evidenceFor } from './growth/queries'
import { evidenceLabel } from './growth/notes'
import { cadences, noteTypes, growthType } from './domain'

export function Fields({ item, update, items }: FieldProps) {
  if (item.kind === 'delegation') return <DelegationFields {...{ item, items, update }} />
  if (item.kind === 'person')
    return (
      <>
        <Field className="em-field">
          Role
          <Input
            value={item.role ?? ''}
            placeholder="Staff engineer"
            onChange={(e) => update({ role: e.target.value })}
          />
        </Field>
        <div className="em-field">
          1:1 cadence
          <Select
            label="1:1 cadence"
            value={item.cadence ?? ''}
            options={[
              { value: '', label: 'Unspecified' },
              ...cadences.map((value) => ({ value, label: value })),
            ]}
            onChange={(cadence) => update({ cadence })}
          />
        </div>
      </>
    )
  if (item.kind === 'growth') {
    const sources = evidenceFor(items, item)
    const type = growthType(item)
    return (
      <>
        <div className="em-field">
          Note type
          <Select
            label="Note type"
            value={type}
            options={['General', ...noteTypes].map((value) => ({ value, label: value }))}
            onChange={(category) => update({ category })}
          />
        </div>
        {type !== 'Performance review' && (!!sources.length || !!item.sourceId) && (
          <div className="em-field">
            Source
            <Select<string>
              label="Source"
              value={item.sourceId ?? ''}
              options={[
                { value: '', label: 'No linked record' },
                ...sources.map((r) => ({ value: r.id, label: evidenceLabel(r) })),
              ]}
              onChange={(id) => update({ sourceId: id || undefined })}
            />
          </div>
        )}
      </>
    )
  }
  return null
}
