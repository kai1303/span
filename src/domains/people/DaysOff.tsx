import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { DraftDialog } from '../../design-system/DraftDialog'
import { Button, DatePicker, Tooltip } from '../../design-system/primitives'
import { moveDay, parseDay } from '../../design-system/dates'
import type { RecordItem } from '../../workspace'
import type { Member } from './roster'
import './days-off.css'

type Range = NonNullable<RecordItem['daysOff']>[number]

export function DaysOffButton({ member, today, edit }: { member: Member; today: string; edit: () => void }) {
  const { person, timeOff, offToday } = member
  const label = offToday ? 'Off today' : timeOff ? 'Upcoming' : 'Add days off'
  const dates =
    timeOff &&
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: timeOff.end.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    }).formatRange(parseDay(timeOff.start), parseDay(timeOff.end))
  return (
    <Button
      className="line pt-away"
      data-away={offToday}
      onClick={edit}
      aria-label={['Days off for ' + person.title, label, dates].filter(Boolean).join(', ')}
    >
      {timeOff ? <TwoToneIcon {...workspaceGlyphs.away} size="auto" /> : <Plus aria-hidden />}
      <span>
        {label}
        {dates && <small>{dates}</small>}
      </span>
    </Button>
  )
}

type Props = {
  person: RecordItem
  today: string
  save: (item: RecordItem) => Promise<void>
  close: () => void
}

export function DaysOffDialog({ person, today, save, close }: Props) {
  const initial = person.daysOff ?? []
  const [ranges, set] = useState<Range[]>(() => (initial.length ? initial : [{ start: today, end: today }]))
  const [edited, touch] = useState(false)
  const sorted = [...ranges].sort((a, b) => a.start.localeCompare(b.start))
  const overlap = sorted.some((r, i) => i > 0 && sorted[i - 1].end >= r.start)
  const changed =
    sorted.length !== initial.length ||
    sorted.some((r, i) => r.start !== initial[i].start || r.end !== initial[i].end)
  function change(next: Range[]) {
    touch(true)
    set(next)
  }
  function replace(index: number, range: Range) {
    change(ranges.map((r, i) => (i === index ? range : r)))
  }
  function add() {
    let day = today
    for (const range of sorted) {
      if (day >= range.start && day <= range.end) day = moveDay(range.end, 1)
    }
    change([...ranges, { start: day, end: day }])
  }
  return (
    <DraftDialog
      title={'Days off · ' + person.title}
      action="Save days off"
      size="compact"
      className="pt-days"
      dirty={edited && changed}
      disabled={overlap || !changed}
      onSave={() => save({ ...person, daysOff: sorted })}
      close={close}
    >
      <small>For one day off, use the same start and end date.</small>
      {ranges.length > 0 && (
        <div className="pt-range">
          <small>Start date</small>
          <small>End date</small>
        </div>
      )}
      {ranges.map(({ start, end }, i) => (
        <div className="pt-range" key={i}>
          <DatePicker
            required
            label={'Start date ' + (i + 1)}
            value={start}
            onChange={(date) => replace(i, { start: date, end: start === end || date > end ? date : end })}
          />
          <DatePicker
            required
            label={'End date ' + (i + 1)}
            min={start}
            value={end}
            onChange={(date) => replace(i, { start, end: date })}
          />
          <Tooltip
            variant="quiet"
            hint="Remove dates"
            aria-label={'Remove dates ' + (i + 1)}
            onClick={() => change(ranges.filter((_, index) => index !== i))}
          >
            <X />
          </Tooltip>
        </div>
      ))}
      {overlap && <small role="alert">These dates overlap. Adjust or remove a range.</small>}
      <Button variant="quiet" onClick={add}>
        <Plus /> Add dates
      </Button>
    </DraftDialog>
  )
}
