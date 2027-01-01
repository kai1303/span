import { CalendarClock, Database, FileCheck, GitBranch } from 'lucide-react'
import { ConnectionMap, Select, Field, Toggle } from '../../design-system'
import { AgentIcon } from './AgentPicker'
import { agentNames } from './agents'
import {
  conditions,
  changeBranch,
  describe,
  mappingFields,
  type WorkflowNode,
  type Config,
} from './automation'
import type { Profiles } from './agentProfiles'

export function BranchNote({ config, details }: { config: Config; details?: boolean }) {
  const b = config.branch
  if (!b) return null
  return (
    <>
      <small>
        {conditions[b.when]} → {b.profile.name} ({agentNames[b.profile.agent]}).
        {b.otherwise
          ? ' Otherwise → ' + b.otherwise.name + ' (' + agentNames[b.otherwise.agent] + ').'
          : ' Otherwise keep the first result.'}
      </small>
      {details && (
        <>
          <small>
            Only the selected agent receives the same source sample. Its findings replace the first result. A
            second call can use additional quota.
          </small>
          {!!b.mapping?.length && (
            <small>Shared finding fields · {b.mapping.map((key) => mappingFields[key]).join(', ')}</small>
          )}
          <small>
            <strong>{b.profile.name}</strong> · {b.profile.instructions}
          </small>
          {b.otherwise && (
            <small>
              <strong>{b.otherwise.name}</strong> · {b.otherwise.instructions}
            </small>
          )}
        </>
      )}
    </>
  )
}
export function BranchEditor({
  config,
  profiles,
  patch,
}: {
  config: Config
  profiles: Profiles
  patch: (value: Partial<Config>) => void
}) {
  const options = Object.entries(profiles).map(([value, p]) => ({
    value,
    label: p.name + ' · ' + agentNames[p.agent],
  }))
  const b = config.branch
  return (
    <>
      <div className="line auto-settings" id="wf-branch" tabIndex={-1}>
        <span>Second pass</span>
        <Select
          label="Conditional agent"
          value={b ? 'current' : 'none'}
          triggerLabel={b?.profile.name ?? 'Off'}
          options={[{ value: 'none', label: 'Off' }, ...options]}
          onChange={(id) => patch(changeBranch(config, 'match', profiles[id]))}
        />
        {b && (
          <Select
            label="Run condition"
            value={b.when}
            options={Object.entries(conditions).map(([value, label]) => ({ value, label }))}
            onChange={(value) =>
              patch({ branch: { ...b, when: value as keyof typeof conditions }, enabled: false })
            }
          />
        )}
      </div>
      {b && (
        <>
          <div className="line auto-settings" id="wf-otherwise" tabIndex={-1}>
            <span>Otherwise</span>
            <Select
              label="Otherwise agent"
              value={b.otherwise ? 'current' : 'none'}
              triggerLabel={b.otherwise?.name ?? 'Keep first result'}
              options={[{ value: 'none', label: 'Keep first result' }, ...options]}
              onChange={(id) => patch(changeBranch(config, 'otherwise', profiles[id]))}
            />
          </div>
          <strong>Data mapping</strong>
          <small>
            Choose which first-pass fields to send with the source sample. Leave all off to send only the
            sources.
          </small>
          <div className="line pub-target">
            {(Object.keys(mappingFields) as (keyof typeof mappingFields)[]).map((key) => {
              const fields = b.mapping ?? []
              return (
                <Field className="line" key={key}>
                  <Toggle
                    checked={fields.includes(key)}
                    onChange={(e) =>
                      patch({
                        enabled: false,
                        branch: {
                          ...b,
                          mapping: e.target.checked ? [...fields, key] : fields.filter((f) => f !== key),
                        },
                      })
                    }
                  />
                  {mappingFields[key]}
                </Field>
              )
            })}
          </div>
          <BranchNote config={config} details />
        </>
      )}
    </>
  )
}
type MapProps = {
  config: Config
  selected?: WorkflowNode
  choose: (id: WorkflowNode) => void
  move?: (id: WorkflowNode, point: [number, number]) => void
}

export function WorkflowSteps({ config, selected, choose, move }: MapProps) {
  const b = config.branch
  const result = config.briefing ? 'Briefing' : 'Review'
  const signal = move ? ('active' as const) : ('preview' as const)
  const action = move ? 'Edit ' : 'Planned '
  const steps = [
    {
      id: 'sources',
      label: 'Sources',
      caption: config.sources.length + ' selected',
      icon: <Database />,
      targets: ['agent'],
      hint: action + 'sources',
      signal,
    },
    {
      id: 'agent',
      label: agentNames[config.agent],
      caption: 'First pass',
      compactLabel: 'First pass',
      hint: action + 'first pass · ' + agentNames[config.agent],
      icon: <AgentIcon id={config.agent} />,
      targets: b ? ['branch', 'otherwise'] : ['output'],
      signal,
    },
    ...(b
      ? [
          {
            id: 'branch',
            label: b.profile.name,
            caption: conditions[b.when],
            compactLabel: 'Match',
            hint: action + 'second pass · ' + b.profile.name,
            icon: <AgentIcon id={b.profile.agent} />,
            targets: ['output'],
            signal,
          },
          {
            id: 'otherwise',
            label: b.otherwise?.name ?? 'Keep result',
            caption: 'Otherwise',
            compactLabel: 'Otherwise',
            hint: action + 'otherwise agent · ' + (b.otherwise?.name ?? 'Keep first result'),
            icon: b.otherwise ? <AgentIcon id={b.otherwise.agent} /> : <GitBranch />,
            targets: ['output'],
            signal,
          },
        ]
      : []),
  ]
  return (
    <ConnectionMap
      label={move ? 'Workflow steps' : 'Planned steps'}
      positions={{
        trigger: [10, 110],
        sources: [171, 110],
        agent: [333, 110],
        branch: [496, 42],
        otherwise: [496, 182],
        output: [659, 110],
        ...config.layout,
      }}
      sources={[
        {
          id: 'trigger',
          label: 'Trigger',
          caption: describe(config),
          hint: action + 'trigger · ' + describe(config),
          icon: <CalendarClock />,
          targets: ['sources'],
          state: 'connected',
          flowing: false,
        },
      ]}
      steps={steps}
      destinations={[
        {
          id: 'output',
          label: result,
          caption: 'Output',
          hint: action + 'output · ' + result,
          icon: <FileCheck />,
        },
      ]}
      selected={selected}
      onSelect={(id) => choose(id as WorkflowNode)}
      onMove={move && ((id, point) => move(id as WorkflowNode, point))}
    />
  )
}
