import { useState, useEffect } from 'react'
import openai from '@iconify-icons/logos/openai-icon'
import claude from '@iconify-icons/logos/claude-icon'
import gemini from '@iconify-icons/logos/google-gemini-icon'
import opencode from '@iconify-icons/logos/opencode-icon'
import { Select } from '../../design-system/primitives'
import { personalEndpoint } from './identity'
import { agentNames, agentIds, type AgentId } from './agents'
import './agents.css'

const icons = { codex: openai, claude, gemini, opencode }
export function AgentIcon({ id }: { id: AgentId }) {
  const { body, width, height } = icons[id]
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '">' + body + '</svg>'
  return (
    <img
      alt=""
      aria-hidden
      className="wa-icon"
      data-agent={id}
      src={'data:image/svg+xml,' + encodeURIComponent(svg)}
    />
  )
}
export type AgentInstallation = { id: AgentId; installed: boolean; tools: boolean }
export function useInstallations() {
  const [agents, load] = useState<AgentInstallation[]>()
  const [error, fail] = useState(false)
  const [nonce, reload] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    fetch(personalEndpoint + '/agents', { cache: 'no-store', signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw Error()
        const data = await response.json()
        if (!Array.isArray(data)) throw Error()
        load(data)
        fail(false)
      })
      .catch(() => {
        if (!request.signal.aborted) {
          load(undefined)
          fail(true)
        }
      })
    return () => request.abort()
  }, [nonce])
  return {
    agents,
    error,
    refresh: () => {
      fail(false)
      load(undefined)
      reload((n) => n + 1)
    },
  }
}
export function AgentPicker({
  value,
  choose,
  disabled,
  label,
}: {
  value: AgentId
  choose: (agent: AgentId) => void
  disabled: boolean
  label: string
}) {
  return (
    <Select
      className="wa-picker"
      label={label}
      value={value}
      disabled={disabled}
      triggerIcon={<AgentIcon id={value} />}
      triggerLabel={agentNames[value]}
      options={agentIds.map((id) => ({ value: id, label: agentNames[id] }))}
      onChange={choose}
    />
  )
}
