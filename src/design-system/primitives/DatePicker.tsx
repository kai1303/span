import { TwoToneIcon } from '../TwoToneIcon'
import { workspaceGlyphs } from '../workspaceGlyphs'
import { Tooltip } from './Tooltip'
import { type ReactNode, useId, useState } from 'react'
import { X } from 'lucide-react'
import { dateKey, parseDay } from '../dates'
import { inRange, typedDate, precisions, type Precision, type Boundary } from '../periods'
import { Button } from './actions'
import { Popover } from './Popover'
import { Switcher } from './Switcher'
import { DateGrid, PeriodGrid } from './DateGrid'
import './date-picker.css'

type Props = {
  label: string
  value: string
  onChange: (date: string) => void
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  icon?: ReactNode
  boundary?: Boundary
}
function DatePanel({ label, value, min, max, required, boundary, onChange }: Props) {
  const id = useId()
  const today = dateKey(new Date())
  const valid = (date: string) => inRange(date, min, max)
  const [cursor, move] = useState(
    valid(value) ? value : min && today < min ? min : max && today > max ? max : today,
  )
  const [mode, setMode] = useState<Precision>('Day')
  const [text, edit] = useState('')
  const [error, report] = useState('')
  const year = parseDay(today).getFullYear() + 1
  const result = typedDate(text, today, boundary)
  const grid = { cursor, value, valid, choose: onChange }
  return (
    <>
      <div className="ds-date-head">
        <div className="line">
          {label}
          {value && !required && (
            <Tooltip
              className="end"
              aria-label={'Clear ' + label.toLowerCase()}
              hint="Clear date"
              onClick={() => onChange('')}
            >
              <X />
            </Tooltip>
          )}
        </div>
        <input
          className="ds-input"
          data-initial
          aria-label={'Type ' + label.toLowerCase()}
          value={text}
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={id + '-feedback'}
          placeholder={
            boundary ? 'Try: May ' + year + ', Q4, 05/20/' + year : 'Try: today, tomorrow, 05/20/' + year
          }
          onChange={(e) => {
            edit(e.target.value)
            report('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              document
                .getElementById(id)
                ?.querySelector<HTMLButtonElement>('[data-initial], [data-origin] button:enabled')
                ?.focus()
            }
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (valid(result)) onChange(result)
            else report(result ? 'Date outside the allowed range' : 'Enter a valid date')
          }}
        />
        <div id={id + '-feedback'} aria-live="polite">
          {error ? (
            <span role="alert">{error}</span>
          ) : (
            valid(result) && <Button onClick={() => onChange(result)}>Use {result} ↵</Button>
          )}
        </div>
        {boundary && (
          <Switcher
            label="Date precision"
            className="ds-precision"
            panelId={id}
            options={precisions}
            value={mode}
            onChange={(v) => {
              setMode(v)
              edit('')
              report('')
            }}
          />
        )}
      </div>
      <div id={id} role={boundary ? 'tabpanel' : undefined} aria-label={mode}>
        {mode === 'Day' || !boundary ? (
          <DateGrid {...grid} today={today} move={move} />
        ) : (
          <PeriodGrid {...grid} mode={mode} boundary={boundary} />
        )}
      </div>
    </>
  )
}

export function DatePicker(props: Props) {
  const { label, value, disabled, min, max, required, onChange } = props
  const [missing, setMissing] = useState(false)
  const display = value
    ? parseDay(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : label
  return (
    <>
      {/* Preserve native form constraints and move validation focus to the visible trigger. */}
      <input
        hidden
        type="date"
        tabIndex={-1}
        aria-label={label}
        value={value}
        disabled={disabled}
        min={min}
        max={max}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        onInvalid={(e) => {
          e.preventDefault()
          setMissing(e.currentTarget.validity.valueMissing)
          const trigger = e.currentTarget.nextElementSibling as HTMLButtonElement
          trigger.focus()
        }}
      />
      <Popover
        kind="dialog"
        label={label}
        disabled={disabled}
        valueLabel={value ? display : undefined}
        surface="ds-date"
        trigger={
          <>
            {props.icon ?? <TwoToneIcon {...workspaceGlyphs.calendar} size={16} />}
            <span className="clip">{display}</span>
          </>
        }
      >
        {(close) => (
          <DatePanel
            {...props}
            onChange={(key) => {
              setMissing(false)
              close()
              onChange(key)
            }}
          />
        )}
      </Popover>
      {required && !value && missing && <span role="alert">Choose a date.</span>}
      {value && !inRange(value, min, max) && (
        <span role="alert">
          Choose a date{min && value < min ? ' on or after ' + min : ' on or before ' + max}.
        </span>
      )}
    </>
  )
}
