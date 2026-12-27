import { Field, Select, Radio } from '../../design-system/primitives'
import type { FieldProps } from '../contracts'
import { healthLevels, riskTypes, exposure } from './domain'

export function Fields({ item, items, update }: FieldProps) {
  if (item.kind === 'project')
    return (
      <div className="em-field">
        Lead assessment
        <Select
          label="Lead assessment"
          value={item.health || ''}
          options={[
            { value: '', label: 'Automatic from linked work' },
            ...healthLevels.slice(1).map((value) => ({ value, label: value })),
          ]}
          onChange={(health) => update({ health })}
        />
      </div>
    )
  if (item.kind !== 'risk') return null
  return (
    <>
      <div className="em-field">
        Type
        <div className="line dl-type" role="radiogroup" aria-label="Type">
          {riskTypes.map((t) => (
            <Field key={t} className="line">
              <Radio
                name="risk-type"
                value={t}
                checked={(item.category || 'Risk') === t}
                onChange={() => update({ category: t, sourceId: undefined })}
              />
              {t}
            </Field>
          ))}
        </div>
      </div>
      <div className="em-field">
        Severity
        <Select
          label="Severity"
          value={item.health || 'Medium'}
          options={exposure.map((value) => ({ value, label: value }))}
          onChange={(health) => update({ health })}
        />
      </div>
      {item.category === 'Dependency' && (
        <div className="em-field em-wide">
          Depends on
          <Select
            label="Depends on"
            value={item.sourceId || ''}
            options={[
              { value: '', label: 'External dependency' },
              ...items
                .filter((p) => p.kind === 'project' && p.id !== item.projectId)
                .map((r) => ({ value: r.id, label: r.title })),
            ]}
            onChange={(id) => update({ sourceId: id || undefined })}
          />
        </div>
      )}
    </>
  )
}
