import { useEffect, useState } from 'react'
import { Button, Notice, Select } from '../../design-system'
import { agentSkills } from '../../shell/agentSkills'
import { agentNames, type AgentId } from './agents'
import { endpoint, example } from './repository'
import type { StudioSkill } from './studioRequests'

export function StudioSkills({
  agent,
  value,
  change,
  disabled,
}: {
  agent: AgentId
  value?: StudioSkill
  change: (selection?: StudioSkill) => void
  disabled: boolean
}) {
  const [open, browse] = useState(false)
  const [items, list] = useState<(StudioSkill & { origin: string; description: string })[]>()
  const [error, fail] = useState('')
  useEffect(() => {
    if (!open || example) return
    const request = new AbortController()
    fail('')
    agentSkills(endpoint, agent, agentNames[agent])
      .load(request.signal)
      .then((entries) => {
        if (!request.signal.aborted) list(entries.map((entry) => ({ ...entry, agent })))
      })
      .catch((e) => {
        if (!request.signal.aborted) fail(e.message)
      })
    return () => request.abort()
  }, [agent, open])
  const active = items?.find((item) => item.id === value?.id)
  return (
    <>
      <div className="line studio-tools">
        <strong>Agent skill</strong>
        {value && <span>{value.name}</span>}
        {!open && (
          <Button variant="action" disabled={disabled || example} onClick={() => browse(true)}>
            Browse skills
          </Button>
        )}
        {value && (
          <Button variant="quiet" disabled={disabled} onClick={() => change()}>
            Remove skill
          </Button>
        )}
      </div>
      {open &&
        (!items ? (
          error ? (
            <Notice>
              {error}{' '}
              <Button variant="quiet" onClick={() => browse(false)}>
                Back
              </Button>
            </Notice>
          ) : (
            <small role="status">Loading installed skills…</small>
          )
        ) : items.length ? (
          <Select
            label="Installed skill"
            value={value?.id ?? ''}
            disabled={disabled}
            triggerLabel={value?.name ?? 'Choose a skill'}
            options={items.map((item) => ({ value: item.id, label: item.name + ' · ' + item.origin }))}
            onChange={(id) => {
              const match = items.find((item) => item.id === id)
              if (match) change({ id, name: match.name, agent })
            }}
          />
        ) : (
          <small>No installed skills found for {agentNames[agent]}.</small>
        ))}
      {active?.description && <small>{active.description}</small>}
      {items && value && !active && <Notice>Skill unavailable. Remove it or choose another.</Notice>}
      <small>
        One installed skill per agent. Applies to Playground and test suites. It grants no extra tools.
      </small>
    </>
  )
}
