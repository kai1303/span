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
export type AgentInstallation = {
  id: AgentId
  installed: boolean
  connected: boolean
  checking?: boolean
  tools: boolean
}
const refreshEvent = 'span:refresh-agents'
export function useInstallations(active = true, keepWarm = false) {
  const [agents, load] = useState<AgentInstallation[]>()
  const [error, fail] = useState(false)
  const [nonce, reload] = useState(0)
  useEffect(() => {
    if (!active && !keepWarm) {
      load(undefined)
      fail(false)
      return
    }
    const recheck = () => reload((n) => n + 1)
    window.addEventListener(refreshEvent, recheck)
    window.addEventListener('focus', recheck)
    let retry: number | undefined
    const request = new AbortController()
    fetch(personalEndpoint + '/agents', { cache: 'no-store', signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw Error()
        const data: AgentInstallation[] = await response.json()
        if (!Array.isArray(data)) throw Error()
        if (request.signal.aborted) return
        // A pending CLI probe isn't a sign-out. Keep only previously verified
        // connections until the next poll confirms or replaces them.
        load((previous) => {
          if (!keepWarm || !previous) return data
          return data.map((agent) => {
            if (!agent.checking || !agent.installed) return agent
            const last = previous.find((a) => a.id === agent.id)
            return last?.installed && last.connected && !last.checking ? last : agent
          })
        })
        fail(false)
        if (data.some((a) => a.checking)) retry = window.setTimeout(recheck, 250)
      })
      .catch(() => {
        if (!request.signal.aborted) {
          load(undefined)
          fail(true)
        }
      })
    return () => {
      window.removeEventListener(refreshEvent, recheck)
      window.removeEventListener('focus', recheck)
      window.clearTimeout(retry)
      request.abort()
    }
  }, [nonce, active, keepWarm])
  const connected = agentIds.filter((id) =>
    agents?.some((a) => a.id === id && !a.checking && a.installed === true && a.connected === true),
  )
  const checking = !agents || agents.some((a) => a.checking)
  return { agents, checking, connected, error, refresh: () => window.dispatchEvent(new Event(refreshEvent)) }
}
export function AgentPicker({
  value,
  choose,
  disabled,
  label,
  available = agentIds,
}: {
  value: AgentId
  choose: (agent: AgentId) => void
  disabled: boolean
  label: string
  available?: AgentId[]
}) {
  return (
    <Select
      className="wa-picker"
      label={label}
      title={agentNames[value]}
      value={value}
      disabled={disabled}
      triggerIcon={<AgentIcon id={value} />}
      triggerLabel={agentNames[value]}
      options={available.map((id) => ({ value: id, label: agentNames[id] }))}
      onChange={choose}
    />
  )
}
