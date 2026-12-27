import { Timer } from 'lucide-react'
import { DatePicker, DurationPresets, Field, Input, Select, TimePicker } from '../design-system/primitives'
import type { FieldProps } from '../domains/contracts'
import { hasWorkflow } from '../collections/filters'
import { stageOptions } from '../design-system/WorkflowStatus'

export function Workflow({ item, update }: FieldProps) {
  if (!hasWorkflow(item.kind)) return null
  return (
    <Select<typeof item.status>
      label="Status"
      options={stageOptions}
      value={item.status}
      onChange={(status) => update({ status })}
    />
  )
}

export function Timing(props: FieldProps) {
  return (
    <>
      {hasWorkflow(props.item.kind) && (
        <div className="em-field">
          <span>Status</span>
          <Workflow {...props} />
        </div>
      )}
      <Schedule {...props} compact />
    </>
  )
}

export function Schedule({ item, update, compact }: FieldProps & { compact?: boolean }) {
  const { kind } = item
  const chip = kind === 'issue' && compact
  const label = kind === 'meeting' ? 'Duration (minutes)' : 'Focus estimate (minutes)'
  const interval = ['project', 'risk', 'objective', 'strategy', 'budget', 'growth'].includes(kind)
  const dated = ['meeting', 'pulse', 'report'].includes(kind)
  const deadline = ['issue', 'decision', 'commitment'].includes(kind)
  return (
    <>
      {kind === 'meeting' && (
        <div className="em-field">
          Meeting type
          <Select<string>
            label="Meeting type"
            options={['Meeting', '1:1', 'Review', 'Team meeting'].map((value) => ({ value, label: value }))}
            value={item.category ?? 'Meeting'}
            onChange={(category) => update({ category })}
          />
        </div>
      )}
      {(interval || dated) && (
        <div className="em-field">
          {dated ? 'Date' : 'Start date'}
          <DatePicker
            label={dated ? 'Date' : 'Start date'}
            boundary={interval ? 'start' : undefined}
            required={dated}
            value={item.start}
            onChange={(start) => update({ start })}
          />
        </div>
      )}
      {(interval || deadline) && (
        <div className="em-field">
          <span>{interval ? 'Target date' : 'Due date'}</span>
          <DatePicker
            label={interval ? 'Target date' : 'Due date'}
            boundary={interval ? 'end' : undefined}
            value={item.target}
            min={interval ? item.start : undefined}
            onChange={(target) => update({ target })}
          />
        </div>
      )}
      {kind === 'meeting' && (
        <>
          <div className="em-field">
            Start time
            <TimePicker
              label="Start time"
              required
              value={item.time ?? ''}
              onChange={(time) => update({ time })}
            />
          </div>
          <div className="em-field">
            <Field className="em-field">
              {label}
              <Input
                type="number"
                required
                min={1}
                value={item.minutes ?? ''}
                onChange={(e) => update({ minutes: e.target.value ? e.target.valueAsNumber : undefined })}
              />
            </Field>
            <DurationPresets value={item.minutes} onChange={(minutes) => update({ minutes })} />
          </div>
        </>
      )}
      {kind === 'issue' && (
        <Field className={chip ? 'em-estimate' : 'em-field'} title={chip ? label : undefined}>
          {chip ? <Timer aria-hidden /> : label}
          <Input
            variant={chip ? 'plain' : 'standard'}
            aria-label={label}
            type="number"
            required
            min={1}
            value={item.minutes ?? ''}
            onChange={(e) => update({ minutes: e.target.value ? e.target.valueAsNumber : undefined })}
          />
          {chip && 'min'}
        </Field>
      )}
    </>
  )
}
