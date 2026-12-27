import { useRef, useState } from 'react'
import { ChevronDown, Clock3 } from 'lucide-react'
import { Switcher } from './Switcher'
import { hours, minuteChoices, parseTime, twoDigits } from '../timeValues'
import { Button } from './actions'
import { Input } from './fields'
import { Popover } from './Popover'
import { TimeWheel } from './TimeWheel'
import './time-picker.css'

export type TimePickerProps = {
  label: string
  value: string
  onChange: (time: string) => void
  required?: boolean
  disabled?: boolean
  name?: string
}

type PanelProps = TimePickerProps & { close: () => void }

function TimePanel({ label, value, onChange, close, required }: PanelProps) {
  const initial = parseTime(value) ?? '09:00'
  const [text, edit] = useState(initial)
  const [selection, select] = useState(initial)
  const [exact, retain] = useState(Number(initial.slice(-2)))
  const input = useRef<HTMLInputElement>(null)
  const [hour, minute] = selection.split(':').map(Number)
  const parsed = parseTime(text)
  function type(raw: string) {
    edit(raw)
    const valid = parseTime(raw)
    if (valid) {
      select(valid)
      retain(Number(valid.slice(-2)))
    }
  }
  function choose(part: 'hour' | 'minute', next: number) {
    const update = (previous: string) =>
      part === 'hour' ? twoDigits(next) + previous.slice(2) : previous.slice(0, 3) + twoDigits(next)
    select(update)
    edit((prev) => update(parseTime(prev) ?? selection))
  }
  function commit(next: string | null) {
    if (next === null) {
      input.current?.focus()
      return
    }
    close()
    if (next !== value) onChange(next)
  }
  return (
    <div
      className="ds-time-panel"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.target instanceof HTMLButtonElement) return
        if (e.key === 'Enter') {
          e.preventDefault()
          commit(parsed)
        } else if (
          e.target !== input.current &&
          /^\d$/.test(e.key) &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey
        ) {
          e.preventDefault()
          input.current?.focus({ preventScroll: true })
          type(e.key)
        }
      }}
    >
      <div className="line ds-time-header">
        <Clock3 aria-hidden />
        <span className="clip">{label}</span>
        <Input
          ref={input}
          aria-label="Exact time"
          placeholder="HH:mm"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          maxLength={5}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => type(e.target.value)}
          aria-invalid={!parsed && text.length >= 4}
        />
      </div>
      <div className="ds-time-labels" aria-hidden>
        <span>Hour</span>
        <span>Minute</span>
      </div>
      <div className="ds-time-columns">
        <TimeWheel label="Hour" initial choices={hours} value={hour} onChange={(n) => choose('hour', n)} />
        <TimeWheel
          label="Minute"
          choices={minuteChoices(exact)}
          value={minute}
          onChange={(n) => choose('minute', n)}
        />
      </div>
      <div className="line ds-time-footer">
        {!parsed ? (
          <small role="status">Use 00:00–23:59</small>
        ) : !required && value ? (
          <Button variant="quiet" onClick={() => commit('')}>
            Clear
          </Button>
        ) : null}
        <Button variant="quiet" className="end" onClick={close}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!parsed} onClick={() => commit(parsed)}>
          Done
        </Button>
      </div>
    </div>
  )
}

export function TimePicker(props: TimePickerProps) {
  const { label, value, onChange, required, disabled, name } = props
  const [missing, report] = useState(false)
  return (
    <>
      <input
        type="time"
        hidden
        tabIndex={-1}
        name={name}
        aria-label={label}
        required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onInvalid={(e) => {
          e.preventDefault()
          report(true)
          const trigger = e.currentTarget.nextElementSibling
          if (trigger instanceof HTMLButtonElement) trigger.focus()
        }}
      />
      <Popover
        label={label}
        valueLabel={value}
        disabled={disabled}
        surface="ds-time-picker"
        className="ds-trigger ds-time-trigger"
        trigger={
          <>
            <Clock3 aria-hidden />
            <span>{value || 'Select time'}</span>
            <ChevronDown className="end" aria-hidden />
          </>
        }
      >
        {(close) => (
          <TimePanel
            {...props}
            close={close}
            onChange={(next) => {
              report(false)
              onChange(next)
            }}
          />
        )}
      </Popover>
      {missing && required && !value && <span role="alert">Choose a time.</span>}
    </>
  )
}

export function DurationPresets({
  value,
  onChange,
}: {
  value?: number
  onChange: (minutes: number) => void
}) {
  return (
    <Switcher
      className="ds-time-presets"
      label="Quick durations"
      options={[15, 30, 45, 60]}
      value={value}
      optionLabel={(minutes) => (minutes === 60 ? '1h' : minutes + 'm')}
      optionAriaLabel={(minutes) => minutes + ' minutes'}
      onChange={onChange}
    />
  )
}
