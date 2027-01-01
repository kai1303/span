import { useEffect, useState } from 'react'
import { AlignLeft, Puzzle, SlidersHorizontal } from 'lucide-react'
import { Field, Panel, Select, TextArea, Toggle } from '../../design-system'
import { LoadingIndicator } from '../../design-system/primitives'
import { agentSkills } from '../../shell/agentSkills'
import { endpoint } from '../workspace/repository'
import type { AgentProfile, AgentRole } from './model'

const descriptions: Record<AgentRole, string> = {
  intake: 'Inspect the ticket and source. Draft the specification or a brief for direct runs.',
  coding:
    'Write code and fix defects in an isolated copy. Spec Kit runs include the speckit-implement skill.',
  testing: 'Record browser flows and diagnose failed checks.',
  review: 'Compare the patch with the requirements. Report concrete defects and unverified behavior.',
  delivery:
    'Span prepares delivery notes from verified results after approval. These settings apply to follow-up questions.',
}
const labels = {
  source: 'Read snapshot files',
  get_spec: 'Read specification',
  get_session: 'Read session status',
  get_artifact: 'Read patch and checks',
  run_playwright: 'Test and record offline web previews',
  request_changes: 'Request automatic repairs',
}
type Props = {
  role: AgentRole
  value: AgentProfile
  claude: boolean
  canSelectSkill: boolean
  set: (patch: Partial<AgentProfile>) => void
}
export function StageGuidance({ role, value, claude, canSelectSkill, set }: Props) {
  const [skills, setSkills] = useState<NonNullable<AgentProfile['skill']>[]>([])
  const [status, report] = useState<string>()
  useEffect(() => {
    const c = new AbortController()
    agentSkills(endpoint, 'codex', 'Codex')
      .load(c.signal)
      .then((rows) => {
        if (c.signal.aborted) return
        setSkills(rows.map(({ name, id }) => ({ agent: 'codex', name, id })))
        report(rows.length ? '' : 'No installed skills available.')
      })
      .catch(() => {
        if (!c.signal.aborted) report('Skill list unavailable.')
      })
    return () => c.abort()
  }, [])
  const toolLabel = (key: keyof typeof labels) =>
    role === 'coding' && key === 'source' ? 'Reuse Intake context and unchanged lines' : labels[key]
  const available = (Object.keys(labels) as (keyof typeof labels)[]).filter((key) => {
    if (claude) return key === 'request_changes'
    if (key === 'run_playwright') return role === 'testing'
    if (key === 'source') return role !== 'delivery'
    if (key === 'get_artifact') return role !== 'intake'
    if (key === 'request_changes') return role === 'testing' || role === 'review'
    return true
  })
  const choices = [{ value: '', label: 'None' }, ...skills.map((s) => ({ value: s.id, label: s.name }))]
  if (value.skill && !choices.some((o) => o.value === value.skill?.id))
    choices.push({ value: value.skill.id, label: value.skill.name })
  return (
    <Panel className="sf-stage-guidance" aria-label="Shared stage settings">
      <p>{descriptions[role]} Settings here apply across profiles.</p>
      {claude && (
        <p>
          Claude Code reviews the patch and test evidence in a separate read-only session. Sign in on the
          machine running Review. Codex handles follow-ups.
        </p>
      )}
      <div className="sf-agent-options">
        {canSelectSkill && (
          <div>
            <span>
              <Puzzle /> Skill
            </span>
            <Select
              label="Additional skill"
              value={value.skill?.id ?? ''}
              options={choices}
              onChange={(id) => set({ skill: skills.find((s) => s.id === id) ?? null })}
            />
            {status === undefined && <LoadingIndicator label="Loading skills" />}
            {status && status !== 'No installed skills available.' && <small role="status">{status}</small>}
          </div>
        )}
      </div>
      <Field className="sf-agent-guidance">
        <span>
          <AlignLeft /> Instructions
        </span>
        <TextArea
          aria-label="Additional instructions"
          className="ds-input"
          rows={3}
          value={value.instructions}
          placeholder="Add guidance…"
          onChange={(e) => set({ instructions: e.target.value })}
        />
      </Field>
      <div className="sf-agent-tools">
        <span>
          <SlidersHorizontal /> Tool permissions
        </span>
        {available.map((key) => (
          <Field key={key}>
            {toolLabel(key)}
            <Toggle
              aria-label={toolLabel(key)}
              checked={!value.disabled.includes(key)}
              onChange={(e) =>
                set({
                  disabled: e.target.checked
                    ? value.disabled.filter((k) => k !== key)
                    : [...value.disabled, key],
                })
              }
            />
          </Field>
        ))}
      </div>
    </Panel>
  )
}
