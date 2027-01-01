import { useState } from 'react'
import { Panel, Select } from '../../design-system'
import { checkoutChoices, checkoutLabel } from './intake'
import {
  labels,
  profileOptions,
  resolveProfile,
  workerLabels,
  describeProfile,
  type FactoryProfile,
  type ProfileSettings,
} from './factoryProfiles'
import { GitBranch, Monitor, RotateCcw, Star } from 'lucide-react'
import { stages, type AgentRole, type Board } from './model'
import { stageModel, type StageModels } from './stageModels'

type Props = {
  board: Board
  editing: FactoryProfile
  settings: ProfileSettings
  update: (value: ProfileSettings) => void
}
export function ProfileDefaults({ board, settings, update, editing }: Props) {
  const { repositories, origins } = checkoutChoices(board)
  const [selected, choose] = useState('')
  const path = repositories.includes(selected) ? selected : repositories[0]
  const applied = resolveProfile(settings, '', editing)
  const overrides = Object.keys(settings.repositories)
  const options = repositories.map((value) => ({
    value,
    label:
      (origins[value] ?? checkoutLabel(value)) +
      (settings.repositories[value] ? ' · ' + labels[settings.repositories[value]] : ''),
  }))
  return (
    <Panel className="sf-profile-defaults" aria-label="Defaults and workers">
      <h3>{labels[editing]} execution</h3>
      <div>
        <span>
          <RotateCcw />
          Automatic repairs
        </span>
        {editing === 'custom' ? (
          <Select
            label="Automatic repair limit"
            options={['1', '2', '3'].map((value) => ({ value, label: value }))}
            value={String(settings.customRepairs)}
            onChange={(n) => update({ ...settings, customRepairs: Number(n) })}
          />
        ) : (
          <small className="sf-repair-count">
            Up to {applied.repairs} {applied.repairs === 1 ? 'repair' : 'repairs'}
          </small>
        )}
      </div>
      <div>
        <span>
          <Monitor />
          Worker
        </span>
        <Select
          label="Profile worker"
          value={applied.worker}
          options={(['auto', 'local', 'remote'] as const).map((value) => ({
            value,
            label: workerLabels[value],
          }))}
          onChange={(worker) => update({ ...settings, workers: { ...settings.workers, [editing]: worker } })}
        />
        <small>
          {applied.worker === 'remote'
            ? 'Requires a configured remote worker for this repository.'
            : applied.worker === 'local'
              ? 'This machine runs Coding, Testing and Review.'
              : 'Uses the remote worker for configured repositories and runs locally elsewhere.'}
        </small>
      </div>
      <h3>Repository overrides · {overrides.length}</h3>
      {path ? (
        <>
          <div>
            <span>
              <GitBranch />
              Repository
            </span>
            <Select label="Profile repository" options={options} value={path} onChange={choose} />
          </div>
          <div>
            <span>
              <Star />
              Profile
            </span>
            <Select
              label="Repository profile"
              options={[{ value: '', label: 'Inherit · ' + labels[settings.workspace] }, ...profileOptions]}
              value={settings.repositories[path] ?? ''}
              onChange={(v) => {
                const next = { ...settings.repositories }
                if (v) next[path] = v as FactoryProfile
                else delete next[path]
                update({ ...settings, repositories: next })
              }}
            />
          </div>
        </>
      ) : (
        <small>Connect a repository to set its default.</small>
      )}
      <p>Task choices override repository defaults. Other repositories use {labels[settings.workspace]}.</p>
    </Panel>
  )
}

export function TaskProfile({
  value,
  choose,
  settings,
  path,
  disabled,
  compact = false,
  saved,
}: {
  value?: FactoryProfile
  choose: (value?: FactoryProfile) => void
  settings?: ProfileSettings
  path?: string
  disabled: boolean
  compact?: boolean
  saved?: StageModels
}) {
  const base = resolveProfile(settings, path)
  const applied = resolveProfile(settings, path, value)
  const models = Object.fromEntries(
    stages.map(({ name }) => {
      const role = name.toLowerCase() as AgentRole
      return [role, stageModel(settings, applied.name, role, saved)]
    }),
  )
  return (
    <Select
      className={compact ? 'sf-profile-select' : undefined}
      label="Task profile"
      disabled={disabled}
      value={value ?? ''}
      title={labels[applied.name] + ' · ' + describeProfile(applied, models)}
      triggerLabel={compact ? labels[applied.name] : undefined}
      options={[
        { value: '', label: 'Inherit · ' + labels[base.name] + ' (' + base.source + ')' },
        ...profileOptions,
      ]}
      onChange={(v) => choose(v ? (v as FactoryProfile) : undefined)}
    />
  )
}
