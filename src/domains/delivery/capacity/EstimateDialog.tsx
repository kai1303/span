import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { Button, Field, Input, Modal, Panel, Select, Switcher } from '../../../design-system/primitives'
import { suggestedFields, type Suggestions } from './suggestions'
import { effort, hours, projectedLoad, type Estimate, type Forecast } from './model'

type Props = {
  initial: Estimate
  matches: Suggestions
  previous?: Estimate
  title: string
  members: Forecast['members']
  apply: (row: Estimate) => void
  close: () => void
}

export function EstimateDialog({ initial, previous, matches, title, members, apply, close }: Props) {
  const [edits, set] = useState<Partial<Estimate>>({})
  const [manual, setManual] = useState(false)
  const mode = edits.mode ?? initial.mode
  const proposed = suggestedFields({ ...initial, mode }, matches)
  const source = Object.keys(proposed).length ? matches[mode] : undefined
  const other = mode === 'assisted' ? 'delegated' : 'assisted'
  const alternative = Object.keys(suggestedFields({ ...initial, mode: other }, matches)).length > 0
  // Suggested hours exist only in the active draft. Switching workflow keeps
  // explicit edits but cannot silently save the other workflow's suggestion.
  const row = { ...initial, ...(manual ? {} : proposed), ...edits }
  const options = [
    { value: '', label: 'Unassigned' },
    ...members.map(({ person }) => ({ value: person.id, label: person.title })),
  ]
  const field = (key: 'build' | 'review' | 'prep' | 'verify' | 'runtime', label: string) => (
    <Field className="em-field">
      {label} (h)
      <Input
        type="number"
        min={0}
        max={10000}
        step="any"
        placeholder="—"
        value={row[key] ?? ''}
        onChange={(e) => set({ ...edits, [key]: e.target.value === '' ? undefined : e.target.valueAsNumber })}
      />
    </Field>
  )
  const assisted = effort(row, 'assisted'),
    agent = effort(row, 'delegated')
  const delta = assisted.work + assisted.review - agent.work - agent.review
  const cost = effort(row)
  const projected = projectedLoad(members, row, previous)
  const total = (e: typeof cost) => (e.missing ? 'Incomplete' : hours(e.work + e.review) + ' human')
  return (
    <Modal
      title="Compare estimates"
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="cap-estimate">
            Apply estimate
          </Button>
        </>
      }
    >
      <form
        id="cap-estimate"
        className="cap-editor"
        onSubmit={(e) => {
          e.preventDefault()
          apply(row)
        }}
      >
        <strong>{title}</strong>
        <div className="em-fields">
          {(['owner', 'reviewer'] as const).map((key) => (
            <div key={key} className="em-field">
              {key === 'owner' ? 'Owner' : 'Reviewer'}
              <Select
                label={key === 'owner' ? 'Owner' : 'Reviewer'}
                options={options}
                value={row[key]}
                triggerLabel={options.find((o) => o.value === row[key])?.label ?? 'Unassigned'}
                onChange={(id) => set({ ...edits, [key]: id })}
              />
            </div>
          ))}
        </div>
        {source ? (
          <Panel className="cap-suggestion">
            <div className="line cap-wrap">
              <strong>{manual ? 'Manual hours' : 'Suggested hours'}</strong>
              <Button variant="pill" className="end" onClick={() => setManual(!manual)}>
                {manual ? 'Use suggestions' : 'Use manual hours'}
              </Button>
            </div>
            <small>
              {source.sources.length === 1
                ? 'Saved estimate for a completed ticket.'
                : 'Median estimates from ' + source.sources.length + ' completed tickets.'}{' '}
              Adjust the hours before applying.
            </small>
            {source.sources.map((s) => (
              <div className="cap-match" key={s.id}>
                <span>{s.title}</span>
                <span>
                  {hours(s.human)} human{s.runtime ? ' · ' + hours(s.runtime) + ' agent' : ''}
                </span>
                <small>{s.reason}</small>
              </div>
            ))}
          </Panel>
        ) : alternative ? (
          <small>
            Switch to {other === 'delegated' ? 'Agent-led' : 'AI-assisted'} for a suggestion from completed
            work.
          </small>
        ) : (
          cost.missing && (
            <small>No similar completed work with saved estimates yet. Enter the hours you know.</small>
          )
        )}
        <Panel className="cap-method" data-selected={row.mode === 'assisted'}>
          <div className="line">
            <TwoToneIcon {...workspaceGlyphs.code} size="auto" /> AI-assisted{' '}
            <small className="end">{total(assisted)}</small>
          </div>
          <div className="cap-inputs">
            {field('build', 'Implementation')}
            {field('review', 'Review')}
          </div>
        </Panel>
        <Panel className="cap-method" data-selected={row.mode === 'delegated'}>
          <div className="line">
            <TwoToneIcon {...workspaceGlyphs.agent} size="auto" /> Agent-led{' '}
            <small className="end">{total(agent)}</small>
          </div>
          <div className="cap-inputs">
            {field('prep', 'Preparation')}
            {field('runtime', 'Agent runtime')}
            {field('verify', 'Verification')}
          </div>
        </Panel>
        <div className="line cap-wrap">
          Use in scenario
          <Switcher
            className="end"
            label="Workflow"
            options={['assisted', 'delegated'] as const}
            value={row.mode}
            optionLabel={(v) => (v === 'assisted' ? 'AI-assisted' : 'Agent-led')}
            onChange={(mode) => set({ ...edits, mode })}
          />
        </div>
        <small role="status">
          {cost.missing
            ? 'Fill all hours for the selected workflow. Agent-led work needs positive runtime and verification.'
            : assisted.missing || agent.missing
              ? 'Enter both estimates to compare human hours.'
              : 'Agent-led work takes ' +
                (delta === 0
                  ? 'the same human time'
                  : hours(Math.abs(delta)) + (delta > 0 ? ' less' : ' more') + ' human time') +
                ' and uses ' +
                hours(agent.runtime) +
                ' of agent runtime.'}
        </small>
        {!cost.missing && (
          <div className="cap-preview" aria-live="polite">
            <small>Team load after this change</small>
            {projected.map(({ person, remaining }) => (
              <div key={person.id} className="line">
                <span className="clip">{person.title}</span>
                <span className="end cap-left" data-over={remaining < -1e-8}>
                  {hours(Math.abs(remaining))}
                  {remaining < -1e-8 ? ' over' : ' left'}
                </span>
              </div>
            ))}
            {(!members.some((m) => m.person.id === row.owner) ||
              (cost.review > 0 && !members.some((m) => m.person.id === row.reviewer))) && (
              <small>Assign the owner and any review work to see the full impact.</small>
            )}
          </div>
        )}
      </form>
    </Modal>
  )
}
