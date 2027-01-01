import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { motion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import { Button, DatePicker, Popover, Switcher, useControlMotion } from '../../design-system'
import { parseDay } from '../../design-system/dates'
import { dayCount, duration, insightsPath } from './view'
import type { InsightProps } from './Summary'

type Props = Pick<InsightProps, 'from' | 'to' | 'today'> & {
  apply: (from: string, to: string) => void
  close: () => void
}

function CustomDates({ from, to, today, apply, close }: Props) {
  const [start, setStart] = useState(from)
  const [end, setEnd] = useState(to)
  return (
    <div className="ins-dates">
      <h2>Custom date range</h2>
      <div className="line">
        Start date
        <DatePicker
          label="Start date"
          value={start}
          max={today}
          required
          boundary="start"
          onChange={(date) => {
            setStart(date)
            if (date > end) setEnd(date)
          }}
        />
      </div>
      <div className="line">
        End date
        <DatePicker
          label="End date"
          value={end}
          max={today}
          required
          boundary="end"
          onChange={(date) => {
            setEnd(date)
            if (date < start) setStart(date)
          }}
        />
      </div>
      <div className="line">
        <small aria-live="polite">{duration(dayCount(start, end))}</small>
        <Button variant="quiet" className="end" onClick={close}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            close()
            apply(start, end)
          }}
        >
          Apply
        </Button>
      </div>
    </div>
  )
}

export function Period(props: InsightProps & { children?: React.ReactNode }) {
  const { page, days, from, to, custom, go, template, indicator } = props
  const { reveal } = useControlMotion()
  const presets = page === 'health' || days === 84 ? [7, 30, 84, 90] : [7, 30, 90]
  const selection = page === 'reports' ? template.key : indicator
  const date = (day: string) =>
    parseDay(day).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: custom ? 'numeric' : undefined,
    })
  return (
    <div className="line ins-period">
      <TwoToneIcon {...workspaceGlyphs.calendar} size={16} />
      <h2 aria-live="polite" aria-atomic="true">
        <motion.span key={from + to + custom} {...reveal}>
          {from === to ? date(from) : date(from) + ' – ' + date(to)}
        </motion.span>
      </h2>
      {props.children}
      <div className="line end ins-ranges">
        <Switcher
          fit
          label="Period"
          options={presets}
          optionLabel={(n) => (n === 84 ? '12 weeks' : duration(n))}
          value={custom ? undefined : days}
          onChange={(n) => go(insightsPath(page, n, selection))}
        />
        <Popover
          label="Custom date range"
          valueLabel={custom ? 'Selected' : undefined}
          align="end"
          trigger={
            <>
              {custom && <Check aria-hidden />}
              Custom <ChevronDown />
            </>
          }
        >
          {(close) => (
            <CustomDates
              {...props}
              close={close}
              apply={(from, to) => go(insightsPath(page, { from, to }, selection))}
            />
          )}
        </Popover>
      </div>
    </div>
  )
}
