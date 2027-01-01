import { TwoToneIcon } from './TwoToneIcon'
import { workspaceGlyphs } from './workspaceGlyphs'
import { useState, type ReactNode } from 'react'
import { ArrowRight, CalendarCheck, ChevronDown, CircleAlert, Plus, X } from 'lucide-react'
import { motion } from 'motion/react'
import {
  Button,
  Collapse,
  DatePicker,
  DurationPresets,
  Initials,
  Input,
  MotionButton,
  Popover,
  Select,
  TimePicker,
} from './primitives'
import { MenuList } from './primitives/Menus'
import { DraftDialog, type Removal } from './DraftDialog'
import { useControlMotion } from './motion'
import { duration } from './home/schedule'
import type { RecordItem } from '../workspace'
import type { meetingPlan } from '../domains/workspace/meetingPlan'
import './meeting-composer.css'

type Props = {
  item: RecordItem
  update: (patch: Partial<RecordItem>) => void
  contacts: RecordItem[]
  plan: ReturnType<typeof meetingPlan>
  changeEnd: (time: string) => void
  warning?: string
  loading?: boolean
  linkInvalid: boolean
  history?: { date: string; notes: string; tasks: string[] }
  agenda: ReactNode
  project: ReactNode
  status?: ReactNode
  close: () => void
  save: () => Promise<void>
  removal?: Removal
  dirty: boolean
}

function MeetingSchedule({ item, update, plan, changeEnd, warning, loading }: Props) {
  const { reveal, interactive } = useControlMotion()
  const conflict = plan.conflicts.length > 0
  return (
    <div className="mc-schedule">
      <div className="mc-range">
        <div>
          <small>Date</small>
          <DatePicker label="Date" required value={item.start} onChange={(start) => update({ start })} />
        </div>
        <div>
          <small>Start</small>
          <TimePicker
            label="Start time"
            required
            value={item.time ?? ''}
            onChange={(time) => update({ time })}
          />
        </div>
        <ArrowRight aria-hidden />
        <div>
          <small>End {plan.overnight && <b>+1 day</b>}</small>
          <TimePicker label="End time" required value={plan.endTime} onChange={changeEnd} />
        </div>
      </div>
      <div className="line mc-length">
        <TwoToneIcon {...workspaceGlyphs.time} size="auto" />
        <span>{duration(item.minutes ?? 0)}</span>
        <DurationPresets value={item.minutes} onChange={(minutes) => update({ minutes })} />
      </div>
      {item.status !== 'Canceled' && (
        <div role="status" className="mc-status" data-conflict={conflict || !plan.valid}>
          <motion.div key={String(conflict) + item.time} {...reveal} className="line">
            {!plan.valid || conflict || warning ? <CircleAlert /> : <CalendarCheck />}
            <span>
              {!plan.valid
                ? 'Choose a valid time within 24 hours.'
                : conflict
                  ? 'Overlaps ' +
                    plan.conflicts[0] +
                    (plan.conflicts.length > 1 ? ' and ' + (plan.conflicts.length - 1) + ' more' : '')
                  : loading
                    ? 'Checking calendar…'
                    : warning
                      ? 'No conflicts in Span'
                      : 'No conflicts on your calendar'}
            </span>
          </motion.div>
          {warning && <small>{warning}</small>}
          {conflict && !loading && (
            <div className="line mc-alternatives">
              {plan.suggestions.length ? (
                <>
                  Available
                  {plan.suggestions.map((time) => (
                    <MotionButton
                      {...interactive}
                      key={time}
                      variant="pill"
                      aria-label={'Move to ' + time}
                      onClick={() => update({ time })}
                    >
                      {time}
                    </MotionButton>
                  ))}
                </>
              ) : (
                'No openings left between 09:00 and 17:00 on this date.'
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Participants({ item, contacts, update }: Props) {
  const one = item.category === '1:1'
  const ids = item.people ?? []
  const people = contacts.filter((p) => ids.includes(p.id))
  const remove = (id: string) => update({ people: ids.filter((i) => i !== id) })
  const { interactive } = useControlMotion()
  return (
    <div className="mc-row">
      <span>
        <TwoToneIcon {...workspaceGlyphs.team} size="auto" />
        Participants
      </span>
      <div className="line mc-people">
        {people.map((p) => (
          <MotionButton
            {...interactive}
            key={p.id}
            className="line mc-chip"
            aria-label={'Remove ' + p.title}
            onClick={() => remove(p.id)}
          >
            <Initials name={p.title} />
            <span className="clip">{p.title}</span>
            <X />
          </MotionButton>
        ))}
        {!contacts.length && <small>Add a team member or stakeholder first.</small>}
        {!!contacts.length && (
          <Popover
            label="Participants"
            kind="listbox"
            surface="ds-multiple"
            trigger={
              <>
                <Plus />
                {one && ids.length ? 'Change' : 'Add people'}
              </>
            }
          >
            {(close) => (
              <MenuList
                label="Participants"
                placeholder="Find a person…"
                mode={one ? 'single' : 'multiple'}
                options={contacts.map((p) => ({
                  value: p.id,
                  label: p.title,
                  icon: <Initials name={p.title} />,
                }))}
                selected={ids}
                choose={(id) => {
                  if (one) {
                    update({ people: [id] })
                    close()
                  } else if (ids.includes(id)) remove(id)
                  else update({ people: [...ids, id] })
                }}
              />
            )}
          </Popover>
        )}
        {!!contacts.length && one && ids.length !== 1 && (
          <small role="status">Choose one person for a 1:1.</small>
        )}
      </div>
    </div>
  )
}

function MeetingContext({ history }: Pick<Props, 'history'>) {
  const [expanded, toggle] = useState(false)
  if (!history) return null
  return (
    <div className="mc-history">
      <Button className="line" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <ChevronDown />
        Previous 1:1 · {history.date}
        <small className="end">{history.tasks.length} open</small>
      </Button>
      <Collapse open={expanded}>
        <p>{history.notes || 'No notes recorded.'}</p>
        {history.tasks.length > 0 && (
          <>
            <strong>Open follow-ups</strong>
            <ul>
              {history.tasks.map((task, i) => (
                <li key={i}>{task}</li>
              ))}
            </ul>
          </>
        )}
      </Collapse>
    </div>
  )
}

export function MeetingComposer(props: Props) {
  const { item, update, project, status, agenda, close, save, removal, dirty, plan, linkInvalid } = props
  const [details, showDetails] = useState(!!item.joinUrl || !!item.location)
  const [expanded, toggle] = useState(!!item.body)
  const editing = !!removal
  const invalid =
    !item.title.trim() || !plan.valid || linkInvalid || (item.category === '1:1' && item.people?.length !== 1)
  return (
    <DraftDialog
      className="ds-meeting-composer"
      title={editing ? 'Edit meeting' : 'New meeting'}
      headerAction={
        <Select<string>
          label="Meeting type"
          value={item.category || 'Meeting'}
          options={['Meeting', '1:1', 'Review', 'Team meeting'].map((value) => ({ value, label: value }))}
          onChange={(category) => update({ category })}
        />
      }
      action={editing ? 'Save changes' : 'Create meeting'}
      disabled={invalid || (editing && !dirty)}
      {...{ close, removal, dirty }}
      onSave={save}
      footerStart={
        !editing
          ? () => (
              <small className="line mc-local">
                <TwoToneIcon {...workspaceGlyphs.lock} size="auto" />
                Span only · No invites sent
              </small>
            )
          : undefined
      }
    >
      <Input
        data-initial
        data-enter-submit
        variant="plain"
        autoComplete="off"
        className="mc-title"
        maxLength={500}
        placeholder="Meeting title"
        aria-label="Meeting title"
        required
        value={item.title}
        onChange={(e) => update({ title: e.target.value })}
      />
      <MeetingSchedule {...props} />
      <div className="mc-context">
        <Participants {...props} />
        <MeetingContext key={item.people?.join(',')} history={props.history} />
        <div className="mc-row">
          <span>
            <TwoToneIcon {...workspaceGlyphs.projects} size="auto" />
            Project
          </span>
          <div className="line mc-links">
            {project}
            {status}
          </div>
        </div>
        <Button className="line mc-disclose" aria-expanded={details} onClick={() => showDetails(!details)}>
          <TwoToneIcon {...workspaceGlyphs.location} size="auto" />
          {details
            ? 'Location and meeting link'
            : item.location || (item.joinUrl ? 'Meeting link added' : 'Add location or meeting link')}
          <ChevronDown className="end" />
        </Button>
        <Collapse open={details}>
          <div className="mc-place">
            <Input
              aria-label="Location"
              placeholder="Room or location"
              maxLength={500}
              value={item.location ?? ''}
              onChange={(e) => update({ location: e.target.value })}
            />
            <div className="line">
              <TwoToneIcon {...workspaceGlyphs.link} size="auto" />
              <Input
                type="url"
                aria-label="Meeting link"
                autoComplete="off"
                placeholder="https://…"
                value={item.joinUrl ?? ''}
                maxLength={4096}
                aria-invalid={linkInvalid}
                onChange={(e) => update({ joinUrl: e.target.value })}
              />
            </div>
          </div>
        </Collapse>
        {linkInvalid && <small role="alert">Use an HTTPS link without embedded credentials.</small>}
      </div>
      <Button className="line mc-disclose" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <TwoToneIcon {...workspaceGlyphs.explorer} size="auto" />
        {expanded || item.body ? 'Agenda and private notes' : 'Add agenda and private notes'}
        <ChevronDown className="end" />
      </Button>
      <Collapse open={expanded}>
        <div className="mc-agenda">{agenda}</div>
      </Collapse>
    </DraftDialog>
  )
}
