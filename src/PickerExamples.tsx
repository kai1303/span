import { useState } from 'react'
import { motion } from 'motion/react'
import { ChevronDown, ListFilter, RotateCcw, Box, Clock3 } from 'lucide-react'
import {
  Panel,
  Dropdown,
  Select,
  MultiSelect,
  DatePicker,
  TimePicker,
  DurationPresets,
  Button,
  Initials,
  useControlMotion,
} from './design-system'
import { dateKey, moveDay } from './design-system/dates'
import { twoDigits } from './design-system/timeValues'
import { stageOptions } from './design-system/WorkflowStatus'
import type { Stage } from './workspace'

const members = ['Jordan', 'Maya Chen', 'Alex Kim', 'Sam Rivera'].map((label) => ({
  value: label,
  label,
  icon: <Initials name={label} />,
}))
const actions = [
  { label: 'Mark in progress', value: 'progress', shortcut: '1' },
  { label: 'Mark completed', value: 'done', shortcut: '2' },
  { label: 'Add me to project', value: 'add', shortcut: '3', divider: true },
  { label: 'Clear members', value: 'clear' },
  { label: 'Set target to tomorrow', value: 'tomorrow', divider: true },
  { label: 'Clear target date', value: 'remove' },
] as const

function ProjectPreview() {
  const { reveal } = useControlMotion()
  const [status, change] = useState<Stage>('Planned')
  const [people, assign] = useState<string[]>([])
  const [target, schedule] = useState('')
  return (
    <motion.div {...reveal} className="pane picker-demo">
      <div className="line">
        <Box /> Payment migration
      </div>
      <div className="picker-fields">
        <div>
          <small>Dropdown</small>
          <Dropdown
            label="Project actions"
            trigger={
              <>
                Actions <ChevronDown />
              </>
            }
            options={actions}
            onSelect={(key) => {
              switch (key) {
                case 'progress':
                  change('In Progress')
                  break
                case 'done':
                  change('Completed')
                  break
                case 'add':
                  assign([...new Set([...people, 'Jordan'])])
                  break
                case 'clear':
                  assign([])
                  break
                case 'tomorrow':
                  schedule(moveDay(dateKey(new Date()), 1))
                  break
                case 'remove':
                  schedule('')
                  break
              }
            }}
          />
        </div>
        <div>
          <small>Select</small>
          <Select label="Status" options={stageOptions} value={status} onChange={change} />
        </div>
        <div>
          <small>Multi-select</small>
          <MultiSelect label="Members" options={members} value={people} onChange={assign} />
        </div>
        <div>
          <small>Date picker</small>
          <DatePicker label="Target date" boundary="end" value={target} onChange={schedule} />
        </div>
      </div>
      <small aria-live="polite">
        {status} · {people.join(', ') || 'No members'} · {target ? 'Target ' + target : 'No target date'}
      </small>
    </motion.div>
  )
}
export function PickerExamples() {
  const [version, reset] = useState(0)
  return (
    <Panel id="pickers" aria-label="Menus and dates">
      <div className="line lib-head">
        <ListFilter />
        <h2>Menus and dates</h2>
        <Button variant="quiet" className="end" onClick={() => reset(version + 1)}>
          <RotateCcw /> Reset project
        </Button>
      </div>
      <ProjectPreview key={version} />
      <small>Choosing a month, quarter, half-year or year sets the target to its last day.</small>
    </Panel>
  )
}

export function TimePickerExample() {
  const [start, setStart] = useState('10:30')
  const [minutes, setMinutes] = useState(30)
  const [optional, choose] = useState('')
  const [hour, minute] = start.split(':').map(Number)
  const end = hour * 60 + minute + minutes
  const endTime = twoDigits(Math.floor(end / 60) % 24) + ':' + twoDigits(end % 60)
  return (
    <Panel id="time-picker" aria-label="Time picker">
      <div className="line lib-head">
        <Clock3 />
        <h2>Time picker</h2>
        <Button
          variant="quiet"
          className="end"
          onClick={() => {
            setStart('10:30')
            setMinutes(30)
            choose('')
          }}
        >
          <RotateCcw /> Reset
        </Button>
      </div>
      <div className="pane picker-demo">
        <div className="line">
          Team sync{' '}
          <small className="end" aria-live="polite">
            {start} – {endTime}
            {end >= 1440 ? ' next day' : ''} · {minutes} min
          </small>
        </div>
        <div className="picker-fields">
          <div>
            <small>Start time</small>
            <TimePicker label="Start time" required value={start} onChange={setStart} />
          </div>
          <div>
            <small>Duration</small>
            <DurationPresets value={minutes} onChange={setMinutes} />
          </div>
          <div>
            <small>Optional</small>
            <TimePicker label="Reminder time" value={optional} onChange={choose} />
          </div>
          <div>
            <small>Disabled</small>
            <TimePicker disabled label="Locked time" value="14:15" onChange={() => {}} />
          </div>
        </div>
        <small>
          Scroll each column or type an exact time like 10:07. Enter applies the time. Escape cancels.
        </small>
      </div>
    </Panel>
  )
}
