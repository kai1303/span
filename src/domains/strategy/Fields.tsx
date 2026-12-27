import { ObjectiveFields } from './objectives/ResultFields'
import { Field, Input, Select } from '../../design-system/primitives'
import type { FieldProps } from '../contracts'
import { investmentReturn } from './domain'
import { fmt } from './format'

export function Fields({ item, update, form }: FieldProps) {
  const seats = item.kind === 'budget' && item.category === 'Headcount'
  function amount(
    field: 'baseline' | 'value' | 'goal' | 'effortDays' | 'actualCost' | 'actualBenefit',
    label: string,
    required = true,
  ) {
    return (
      <Field className="em-field">
        {label}
        <Input
          type="number"
          step={seats ? 1 : 'any'}
          min={0}
          required={required}
          value={item[field] ?? ''}
          onChange={(e) => update({ [field]: e.target.value === '' ? undefined : e.target.valueAsNumber })}
        />
      </Field>
    )
  }
  const currency = (
    <Field className="em-field">
      Currency
      <Input
        value={item.unit ?? 'USD'}
        maxLength={3}
        pattern="[A-Za-z]{3}"
        required
        placeholder="USD"
        onChange={(e) => update({ unit: e.target.value.toUpperCase() })}
      />
    </Field>
  )
  if (item.kind === 'objective') return <ObjectiveFields {...{ item, update, form }} />
  if (item.kind === 'strategy') {
    const roi = investmentReturn(item)
    const realized = investmentReturn({ baseline: item.actualCost, value: item.actualBenefit })
    return (
      <>
        {amount('baseline', 'Estimated cost', false)}
        {amount('value', 'Expected benefit', false)}
        {currency}
        <Field className="em-field">
          Expected ROI<output>{roi == null ? 'Add cost and benefit' : fmt(roi) + '%'}</output>
        </Field>
        {amount('effortDays', 'Effort (person-days)', false)}
        <Field className="em-field">
          Realized ROI<output>{realized == null ? 'No actuals' : fmt(realized) + '%'}</output>
        </Field>
        {amount('actualCost', 'Actual cost', false)}
        {amount('actualBenefit', 'Realized benefit', false)}
        <small className="em-wide">Use the same period and currency for estimates and actuals.</small>
      </>
    )
  }
  if (item.kind === 'budget')
    return (
      <>
        <div className="em-field">
          Allocation
          <Select
            label="Allocation"
            value={item.category || 'Spend'}
            options={['Spend', 'Headcount'].map((value) => ({ value, label: value }))}
            onChange={(category) => update({ category, unit: undefined, goal: undefined, value: undefined })}
          />
        </div>
        {!seats && currency}
        {amount('goal', seats ? 'Approved seats' : 'Approved budget')}
        {amount('value', seats ? 'Filled seats' : 'Actual spend')}
      </>
    )
  return null
}
