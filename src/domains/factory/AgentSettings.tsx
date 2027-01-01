import { ArrowLeft, Settings2, Star } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Modal, Notice, Switcher } from '../../design-system'
import { useChatModel } from '../../shell/useChatModel'
import { endpoint } from '../workspace/repository'
import { useFactoryScope } from './FactoryScope'
import { InlineStageModels } from './InlineStageModels'
import { ProfileDefaults } from './ProfileSettingsPanel'
import { StageGuidance } from './StageGuidance'
import { defaults, labels } from './factoryProfiles'
import { stages, type AgentProfile, type AgentRole } from './model'
import { presetModel, stageModel, updateStage, type StageModel } from './stageModels'
import './profileEditor.css'

const profiles = ['fast', 'balanced', 'quality', 'custom'] as const
const roles = stages.map(({ name }) => ({ label: name, value: name.toLowerCase() as AgentRole }))
const empty: AgentProfile = { instructions: '', model: '', skill: null, disabled: [] }
function baseline(role: AgentRole, saved = empty): AgentProfile {
  if (role !== 'review' || saved.provider) return saved
  return { ...saved, provider: 'claude', model: 'opus', effort: undefined, skill: null }
}

export function AgentSettings({ close }: { close: () => void }) {
  const scope = useFactoryScope()!
  const initial = scope.board?.factoryProfiles ?? defaults
  const [policy, setPolicy] = useState<typeof initial>()
  const settings = policy ?? initial
  const [editing, editProfile] = useState(initial.workspace)
  const [view, show] = useState<'models' | 'defaults' | AgentRole>('models')
  const [drafts, edit] = useState<Partial<Record<AgentRole, AgentProfile>>>({})
  const models = useChatModel('codex', endpoint)
  const panel = useRef<HTMLDivElement>(null)
  const previous = useRef(view)
  useLayoutEffect(() => {
    const root = panel.current
    root?.parentElement?.scrollTo({ top: 0 })
    const from = previous.current
    previous.current = view
    if (from === view) return
    const selector =
      view === 'models' && from !== 'defaults' ? '[data-stage="' + from + '"]' : '.sf-profile-back'
    root?.closest('dialog')?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
  }, [view])
  const agents = { ...scope.board?.profiles, ...drafts }
  const saved = (role: AgentRole) => baseline(role, agents[role])
  const current = (role: AgentRole) => stageModel(settings, editing, role, agents)
  function patch(role: AgentRole, change: Partial<AgentProfile>) {
    edit({ ...drafts, [role]: { ...saved(role), ...change } })
  }
  function select(role: AgentRole, choice?: StageModel) {
    if (presetModel(editing, role)) return setPolicy(updateStage(settings, editing, role, choice))
    const { provider, model, effort } = choice ?? baseline(role)
    patch(role, { model, provider, effort, ...(provider === 'claude' ? { skill: null } : {}) })
  }
  const changed = roles.filter(
    ({ value }) =>
      drafts[value] &&
      JSON.stringify(drafts[value]) !== JSON.stringify(baseline(value, scope.board?.profiles?.[value])),
  )
  const invalid = changed.find(
    ({ value }) => new TextEncoder().encode(drafts[value]!.instructions).length > 2000,
  )
  const policyChanged = JSON.stringify(settings) !== JSON.stringify(initial)
  const dirty = policyChanged || !!changed.length
  const save = async () => {
    const changes = Object.fromEntries(changed.map(({ value }) => [value, drafts[value]]))
    if (
      await scope.request(
        '/agents',
        { changes, factoryProfiles: policyChanged ? { ...settings, routing: undefined } : undefined },
        'PUT',
      )
    )
      close()
  }
  const footer = (
    <>
      <small className="sf-save-info" role="status">
        {scope.live.length
          ? 'Wait for active runs to finish.'
          : dirty
            ? 'Unsaved changes'
            : 'Applies to new tasks'}
      </small>
      <Button variant="quiet" onClick={close}>
        Cancel
      </Button>
      <Button
        variant="primary"
        disabled={scope.busy || !!scope.live.length || !!invalid || !dirty}
        onClick={save}
      >
        Save changes
      </Button>
    </>
  )
  const role = view === 'models' || view === 'defaults' ? undefined : view
  const title = role
    ? roles.find((r) => r.value === role)!.label + ' settings'
    : view === 'defaults'
      ? 'Defaults & workers'
      : 'Factory profiles'
  const headerAction = (
    <Button
      className="sf-profile-back"
      variant="quiet"
      onClick={() => show(view === 'models' ? 'defaults' : 'models')}
    >
      {view === 'models' ? (
        <>
          <Settings2 />
          Defaults & workers
        </>
      ) : (
        <>
          <ArrowLeft />
          Stage models
        </>
      )}
    </Button>
  )
  const isDefault = editing === settings.workspace
  return (
    <Modal title={title} headerAction={headerAction} onClose={close} footer={footer}>
      <div className="sf-agent-settings" ref={panel}>
        {!role && (
          <div className="sf-profile-nav">
            <Switcher
              label="Profile to edit"
              options={profiles}
              optionLabel={(n) => labels[n]}
              value={editing}
              onChange={editProfile}
            />
            <Button
              variant="quiet"
              disabled={isDefault}
              onClick={() => setPolicy({ ...settings, workspace: editing })}
            >
              <Star fill={isDefault ? 'currentColor' : 'none'} />
              {isDefault ? 'Workspace default' : 'Make default'}
            </Button>
          </div>
        )}
        {view === 'models' && (
          <InlineStageModels
            models={models}
            current={current}
            follows={!settings.models?.[editing]?.testing}
            guidance={show}
            update={select}
          />
        )}
        {view === 'defaults' && scope.board && (
          <ProfileDefaults board={scope.board} editing={editing} settings={settings} update={setPolicy} />
        )}
        {role && (
          <StageGuidance
            role={role}
            value={saved(role)}
            claude={current(role).provider === 'claude'}
            canSelectSkill={current(role).provider !== 'claude' && saved(role).provider !== 'claude'}
            set={(change) => patch(role, change)}
          />
        )}
        {invalid && <Notice role="alert">Shorten the {invalid.label} instructions to 2,000 bytes.</Notice>}
        {scope.error && <Notice role="alert">{scope.error}</Notice>}
      </div>
    </Modal>
  )
}
