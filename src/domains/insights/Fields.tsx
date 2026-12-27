import { Field, Input, Select } from '../../design-system/primitives'
import type { FieldProps } from '../contracts'

import { families, metricGroup, groupLabels, lowerIsBetter, targetLabels } from './indicators'
export function Fields({ item, update }: FieldProps) {
  const metric = item.kind === 'metric'
  if (!metric && item.kind !== 'pulse') return null
  const categories = metric ? ['Leading', 'Lagging', 'Guardrail'] : ['Morale', 'Workload', 'Clarity']
  return (
    <>
      <div className="em-field">
        {metric ? 'Indicator type' : 'Dimension'}
        <Select
          label={metric ? 'Indicator type' : 'Dimension'}
          value={item.category || categories[0]}
          options={categories.map((value) => ({
            value,
            label: value === 'Workload' ? 'Sustainable pace' : value,
          }))}
          onChange={(category) => update({ category })}
        />
      </div>
      <div className="em-field">
        {metric ? 'Current reading' : 'Rating'}
        {metric ? (
          <Input
            aria-label="Current reading"
            type="number"
            required
            step="any"
            value={item.value ?? ''}
            onChange={(e) => update({ value: e.target.value === '' ? undefined : e.target.valueAsNumber })}
          />
        ) : (
          <Select
            label="Rating"
            value={String(item.value ?? '')}
            options={[
              { value: '', label: 'Choose a score', disabled: true },
              ...['Very poor', 'Poor', 'Mixed', 'Good', 'Excellent'].map((text, i) => ({
                value: String(i + 1),
                label: i + 1 + ' · ' + text,
              })),
            ]}
            onChange={(value) => update({ value: Number(value) })}
            required
          />
        )}
      </div>
      {metric ? (
        <>
          <div className="em-field">
            Metric group
            <Select
              label="Metric group"
              value={metricGroup(item) ?? ''}
              options={[
                { value: '', label: 'Ungrouped' },
                ...families.map((value) => ({ value, label: value })),
              ]}
              onChange={(group) => update({ labels: groupLabels(item, group) })}
            />
          </div>
          <Field className="em-field">
            Goal
            <Input
              type="number"
              step="any"
              value={item.goal ?? ''}
              onChange={(e) => update({ goal: e.target.value === '' ? undefined : e.target.valueAsNumber })}
            />
          </Field>
          <div className="em-field">
            Target direction
            <Select
              label="Target direction"
              value={lowerIsBetter(item) ? 'lower' : 'higher'}
              options={[
                { value: 'higher', label: 'Higher is better (≥)' },
                { value: 'lower', label: 'Lower is better (≤)' },
              ]}
              onChange={(direction) => update({ labels: targetLabels(item, direction === 'lower') })}
            />
          </div>
          <Field className="em-field">
            Unit
            <Input
              value={item.unit ?? ''}
              placeholder="%, ms, hours"
              onChange={(e) => update({ unit: e.target.value })}
            />
          </Field>
        </>
      ) : (
        <small className="em-wide">Rate the team from 1 to 5. A higher score is better.</small>
      )}
    </>
  )
}
