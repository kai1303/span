import { useState } from 'react'
import { motion } from 'motion/react'
import {
  Button,
  Field,
  Input,
  TextArea,
  Toggle,
  Modal,
  MotionButton,
  Select,
  TimePicker,
  useControlMotion,
} from '../../design-system'
import { AgentPicker } from './AgentPicker'
import { agentNames } from './agents'
import { AiSources } from './AiSources'
import { sources, type Source } from './syncReview'
import {
  describe,
  changeAgent,
  connected,
  days,
  frequencies,
  problem,
  type Config,
  type Frequency,
} from './automation'

type Props = {
  initial: Config
  existing: boolean
  available: Source[]
  offset: string
  error: string
  busy: boolean
  save: (value: Config) => void
  close: () => void
}
const schedules = (Object.keys(frequencies) as Frequency[]).map((value) => ({
  value,
  label: frequencies[value],
}))
const outputs = [
  { value: 'review', label: 'Review suggestions' },
  { value: 'briefing', label: 'Briefing only' },
]
export function AutomationEditor({ initial, existing, available, offset, error, busy, save, close }: Props) {
  const [config, set] = useState(initial)
  const [confirming, confirm] = useState(false)
  const { interactive, update } = useControlMotion()
  const invalid = problem(config, available)
  const missing = config.sources.filter((s) => !connected(s, available))
  const agent = agentNames[config.agent]
  const patch = (value: Partial<Config>) => set((prev) => ({ ...prev, ...value }))
  const removeMissing = () => {
    const kept = config.sources.filter((s) => connected(s, available))
    patch({
      sources: kept,
      calendarDetails: config.calendarDetails && kept.some((s) => s.id === 'googlecalendar'),
    })
  }
  const commit = () => save({ ...config, name: config.name.trim(), instructions: config.instructions.trim() })
  if (confirming && !invalid)
    return (
      <Modal
        key="confirm"
        title="Enable automation?"
        busy={busy}
        onClose={() => confirm(false)}
        footer={
          <>
            <Button variant="quiet" disabled={busy} onClick={() => confirm(false)}>
              Back
            </Button>
            <MotionButton {...interactive} variant="primary" disabled={busy} onClick={commit}>
              {busy ? 'Saving…' : 'Save and enable'}
            </MotionButton>
          </>
        }
      >
        <div className="pub-body auto-detail">
          <strong>
            {config.name} · {describe(config)}
          </strong>
          <div>
            While the local API runs, {agent} will receive the following data on this schedule (UTC{offset}).
            Runs may use plan quota.
          </div>
          {config.sources.map((s) => (
            <div key={s.id}>
              <strong>{sources[s.id].name}</strong> · {s.scope}
              <br />
              <small>{sources[s.id].detail}</small>
            </div>
          ))}
          {config.calendarDetails && (
            <div className="ai-warning">Includes Calendar description excerpts on every run.</div>
          )}
          <small>
            {config.briefing
              ? 'The latest briefing stays on this automation.'
              : 'Suggestions go to AI sync for review.'}{' '}
            Nothing is published automatically.
          </small>
          {error && (
            <div className="ai-warning" role="alert">
              {error}
            </div>
          )}
        </div>
      </Modal>
    )
  return (
    <Modal
      key="editor"
      title={existing ? 'Edit automation' : 'New automation'}
      onClose={close}
      busy={busy}
      headerAction={
        <AgentPicker
          label="Automation agent"
          value={config.agent}
          disabled={busy}
          choose={(id) => set(changeAgent(config, id))}
        />
      }
      footer={
        <>
          <Field className="line auto-enable">
            <Toggle
              checked={config.enabled}
              disabled={busy}
              onChange={(e) => patch({ enabled: e.target.checked })}
            />
            Enable schedule
          </Field>
          <Button variant="quiet" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <MotionButton
            {...interactive}
            variant="primary"
            disabled={busy || !!invalid}
            onClick={() => (config.enabled ? confirm(true) : commit())}
          >
            {busy ? 'Saving…' : config.enabled ? 'Review schedule' : 'Save paused'}
          </MotionButton>
        </>
      }
    >
      <div className="pub-body auto-editor" inert={busy}>
        <Field className="auto-field">
          Name
          <Input
            placeholder="Name your automation"
            value={config.name}
            maxLength={70}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </Field>
        <div className="line auto-settings">
          <span>Schedule</span>
          <Select
            label="Frequency"
            options={schedules}
            value={config.frequency}
            onChange={(frequency) => patch({ frequency })}
          />
          {config.frequency === 'weekly' && (
            <Select
              label="Weekday"
              options={days.map((label, i) => ({ label, value: String(i) }))}
              value={String(config.weekday)}
              onChange={(v) => patch({ weekday: Number(v) })}
            />
          )}
          {!['meeting', 'fourHours'].includes(config.frequency) && (
            <TimePicker required label="Run time" value={config.time} onChange={(time) => patch({ time })} />
          )}
        </div>
        <div className="line auto-settings">
          <span>Output</span>
          <Select
            label="Output policy"
            options={outputs}
            value={config.briefing ? 'briefing' : 'review'}
            onChange={(v) => patch({ briefing: v === 'briefing' })}
          />
        </div>
        <motion.small {...update} key={String(config.briefing)}>
          {config.briefing
            ? 'Read the latest findings here. The task queue stays unchanged.'
            : 'New suggestions go to AI sync → Review. Only you can save tasks.'}
        </motion.small>
        <Field className="auto-field">
          Instructions
          <TextArea
            maxLength={800}
            rows={3}
            value={config.instructions}
            onChange={(e) => patch({ instructions: e.target.value })}
            placeholder="What should the agent look for?"
          />
        </Field>
        <div className="line">
          <strong>Sources</strong>
          <small>{config.sources.length} selected</small>
        </div>
        {!available.length && <small>Connect or resume apps under All to choose sources.</small>}
        {!!missing.length && (
          <div className="ai-warning">
            Access changed for {missing.map((s) => sources[s.id].name).join(', ')}.{' '}
            <Button variant="action" onClick={removeMissing}>
              Remove unavailable
            </Button>
          </div>
        )}
        <div className="auto-sources">
          <AiSources
            automated
            agentName={agent}
            available={available}
            selected={config.sources}
            busy={busy}
            calendarDetails={config.calendarDetails}
            shareCalendar={(calendarDetails) => patch({ calendarDetails })}
            select={(sources) => patch({ sources })}
            text={false}
            include={() => {}}
            setup={() => {}}
          />
        </div>
        <small>Scheduled runs use local time (UTC{offset}). Publishing always requires your approval.</small>
        {(error || invalid) && (
          <div role={error ? 'alert' : 'status'} className="ai-warning">
            {error || invalid}
          </div>
        )}
      </div>
    </Modal>
  )
}
