import { useRef, useState, type KeyboardEvent } from 'react'
import { WorkflowVersions } from './WorkflowVersions'
import { History, Undo2, Redo2 } from 'lucide-react'
import type { DraftChange } from './workflowHistory'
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
import { example } from './repository'
import { applyProfile, type Profiles } from './agentProfiles'
import { WorkflowSteps, BranchEditor, BranchNote } from './WorkflowSteps'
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
  events,
  problem,
  type Config,
  type WorkflowNode,
  type Frequency,
} from './automation'

type Props = {
  id?: string
  stale: boolean
  config: Config
  set: (value: DraftChange, group?: symbol) => void
  canUndo: boolean
  canRedo: boolean
  profiles: Profiles
  waiting?: boolean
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
export function AutomationEditor({
  id,
  stale,
  config,
  set,
  canUndo,
  canRedo,
  waiting,
  profiles,
  available,
  offset,
  error,
  busy,
  save,
  close,
}: Props) {
  const [versions, showVersions] = useState(false)
  const [restored, setRestored] = useState<number>()
  const patch: Props['set'] = (change, group) => {
    setRestored(undefined)
    set(change, group)
  }
  function select(node: WorkflowNode) {
    showVersions(false)
    setSelection(node)
  }
  const [selection, setSelection] = useState<WorkflowNode>('agent')
  const selected =
    !config.branch && (selection === 'branch' || selection === 'otherwise') ? 'agent' : selection
  const gesture = useRef<symbol | undefined>(undefined)
  const textEdit = useRef<symbol | undefined>(undefined)
  const beginTextEdit = () => {
    textEdit.current = Symbol()
  }
  // The source picker can report both selection and Calendar detail access in one event.
  const sourceEdit = Symbol()
  const [confirming, confirm] = useState(false)
  const { interactive, update } = useControlMotion()
  const invalid = stale
    ? 'This workflow changed elsewhere. Cancel and reopen it before saving.'
    : problem(config, available)
  const missing = config.sources.filter((s) => !connected(s, available))
  const agent = agentNames[config.agent]
  function shortcut(e: KeyboardEvent<HTMLDivElement>) {
    if (
      busy ||
      confirming ||
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.altKey ||
      !(e.metaKey || e.ctrlKey)
    )
      return
    if (
      e.target instanceof HTMLElement &&
      (e.target.isContentEditable ||
        e.target.closest('textarea,input:not([type="checkbox"]):not([type="radio"]),select,[role="textbox"]'))
    )
      return
    const key = e.key.toLowerCase()
    if (key !== 'z' && !(key === 'y' && e.ctrlKey && !e.shiftKey)) return
    e.preventDefault()
    e.stopPropagation()
    patch(key === 'y' || e.shiftKey ? 'redo' : 'undo')
  }
  const removeMissing = () => {
    const kept = config.sources.filter((s) => connected(s, available))
    patch({
      sources: kept,
      calendarDetails: config.calendarDetails && kept.some((s) => s.id === 'googlecalendar'),
    })
  }
  const commit = () => save({ ...config, name: config.name.trim(), instructions: config.instructions.trim() })
  const confirmation = confirming && !invalid && (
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
          {config.requireApproval
            ? 'Each scheduled run waits for your approval before sending the selected data to ' + agent
            : 'While the local API runs, ' + agent + ' will receive the following data on this schedule'}{' '}
          (UTC{offset}). Runs may use plan quota.
        </div>
        <div>{config.instructions}</div>
        <BranchNote config={config} details />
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

  const branch = selected === 'branch' || selected === 'otherwise'
  return (
    <div
      role="region"
      className="auto-editor workflow-editor"
      aria-label="Workflow editor"
      onKeyDown={shortcut}
    >
      <div className="line auto-editor-bar">
        <Field className="auto-field">
          Name
          <Input
            disabled={busy}
            placeholder="Name your automation"
            value={config.name}
            maxLength={70}
            onFocus={beginTextEdit}
            onChange={(e) => patch({ name: e.target.value }, textEdit.current)}
          />
        </Field>
        <Field className="line auto-enable">
          <Toggle
            checked={config.enabled}
            disabled={busy || example}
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
      </div>
      {waiting && <div className="ai-warning">Saving changes cancels the pending approval.</div>}
      <div
        inert={busy}
        className="auto-map-frame"
        onPointerDownCapture={() => {
          gesture.current = Symbol()
        }}
        onLostPointerCapture={() => {
          gesture.current = undefined
        }}
        onPointerUpCapture={() => {
          gesture.current = undefined
        }}
        onPointerCancelCapture={() => {
          gesture.current = undefined
        }}
      >
        <WorkflowSteps
          config={config}
          selected={selected}
          choose={select}
          move={(id, point) => {
            select(id)
            patch({ layout: { ...config.layout, [id]: point } }, gesture.current)
          }}
        />
        <div className="line auto-map-foot">
          <small>Select a step to edit. Drag or use arrow keys to move it.</small>
          <div className="line auto-history">
            {id && (
              <Button variant="quiet" aria-expanded={versions} onClick={() => showVersions(!versions)}>
                <History /> Versions
              </Button>
            )}
            <Button
              variant="quiet"
              disabled={!canUndo}
              aria-keyshortcuts="Meta+Z Control+Z"
              onClick={() => patch('undo')}
            >
              <Undo2 /> Undo
            </Button>
            <Button
              variant="quiet"
              disabled={!canRedo}
              aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y"
              onClick={() => patch('redo')}
            >
              <Redo2 /> Redo
            </Button>
            <Button variant="quiet" disabled={!config.layout} onClick={() => patch({ layout: undefined })}>
              Reset positions
            </Button>
          </div>
        </div>
      </div>
      <div className="line auto-editor-status">
        {restored && (
          <small role="status">Version {restored} restored to a paused draft. Save to apply it.</small>
        )}
        {error || invalid ? (
          <div role={error ? 'alert' : 'status'} className="ai-warning">
            {error || invalid}
          </div>
        ) : (
          !restored && (
            <small>
              {example
                ? 'Example edits stay paused until reload.'
                : 'Local time (UTC' + offset + '). Publishing requires your approval.'}
            </small>
          )
        )}
        {invalid &&
          (!config.sources.length ||
            missing.length > 0 ||
            config.frequency === 'pullRequestChanged' ||
            config.frequency === 'meeting' ||
            config.calendarDetails) &&
          (versions || selected !== 'sources') && (
            <Button variant="action" onClick={() => select('sources')}>
              Choose sources
            </Button>
          )}
      </div>
      <motion.div
        {...update}
        key={versions ? 'versions' : selected}
        className="pub-body auto-settings-panel"
        inert={busy}
      >
        {versions && id ? (
          <WorkflowVersions
            id={id}
            draft={config}
            available={available}
            restore={(next, number) => {
              setRestored(number)
              set(next)
              select(next.sources.length ? 'agent' : 'sources')
            }}
          />
        ) : (
          <>
            {selected === 'agent' && (
              <>
                <div className="line auto-settings">
                  <strong>First pass</strong>{' '}
                  <AgentPicker
                    label="Automation agent"
                    value={config.agent}
                    disabled={busy}
                    choose={(id) => patch(changeAgent(config, id))}
                  />
                </div>
                {!!Object.keys(profiles).length && (
                  <div className="line auto-settings">
                    <span>Profile</span>
                    <Select
                      label="Apply profile"
                      value=""
                      triggerLabel="Use a saved agent"
                      options={Object.entries(profiles).map(([value, p]) => ({
                        value,
                        label: p.name + ' · ' + agentNames[p.agent],
                      }))}
                      onChange={(id) => patch(applyProfile(config, profiles[id]))}
                    />
                    <small>Replaces instructions and clears source permissions.</small>
                  </div>
                )}
                <Field className="auto-field">
                  Instructions
                  <TextArea
                    id="wf-agent"
                    maxLength={800}
                    rows={3}
                    value={config.instructions}
                    onFocus={beginTextEdit}
                    onChange={(e) => patch({ instructions: e.target.value }, textEdit.current)}
                    placeholder="What should the agent look for?"
                  />
                </Field>

                {!Object.keys(profiles).length && !config.branch && (
                  <small>Save an agent in Agent Studio to connect a second pass.</small>
                )}
                {config.branch && (
                  <Button variant="action" onClick={() => select('branch')}>
                    Edit conditional agents
                  </Button>
                )}
              </>
            )}
            {(branch || (selected === 'agent' && !config.branch && !!Object.keys(profiles).length)) && (
              <>
                {branch && <strong>{selected === 'branch' ? 'Conditional agent' : 'Otherwise'}</strong>}
                <BranchEditor
                  config={config}
                  profiles={profiles}
                  patch={(value) => {
                    patch(value)
                    if (!value.branch) select('agent')
                    else if (!config.branch) select('branch')
                  }}
                />
                <small>Changing agents pauses this workflow and clears source access for review.</small>
              </>
            )}
            {selected === 'trigger' && (
              <>
                {' '}
                <div className="line auto-settings" id="wf-trigger" tabIndex={-1}>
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
                  {!(config.frequency in events) && !['meeting', 'fourHours'].includes(config.frequency) && (
                    <TimePicker
                      required
                      label="Run time"
                      value={config.time}
                      onChange={(time) => patch({ time })}
                    />
                  )}
                </div>
                {config.frequency in events && (
                  <small>
                    Watches local changes while Span runs. Changes between checks trigger one run using only
                    your selected sources. Existing records set the starting point.
                  </small>
                )}
                <Field className="line auto-enable">
                  <Toggle
                    checked={!!config.requireApproval}
                    disabled={busy}
                    onChange={(e) => patch({ requireApproval: e.target.checked })}
                  />
                  Approve before running
                </Field>
                {config.requireApproval && (
                  <small>
                    Each scheduled run waits here until you approve or skip it.{' '}
                    {config.frequency === 'meeting' &&
                      'Span checks Calendar for upcoming meetings before requesting approval.'}
                  </small>
                )}
              </>
            )}
            {selected === 'sources' && (
              <>
                {' '}
                <div className="line" id="wf-sources" tabIndex={-1}>
                  <strong>Sources</strong>
                  <small>{config.sources.length} selected</small>
                </div>
                {!available.length && (
                  <small>Connect or resume apps in Integrations to choose sources.</small>
                )}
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
                    shareCalendar={(calendarDetails) => patch({ calendarDetails }, sourceEdit)}
                    select={(sources) => patch({ sources }, sourceEdit)}
                    text={false}
                    include={() => {}}
                    setup={() => {}}
                  />
                </div>
              </>
            )}
            {selected === 'output' && (
              <>
                {' '}
                <div className="line auto-settings" id="wf-output" tabIndex={-1}>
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
              </>
            )}
          </>
        )}
      </motion.div>
      {confirmation}
    </div>
  )
}
