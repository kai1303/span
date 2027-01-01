import { useState, useEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { RefreshCw, Check } from 'lucide-react'
import { Anchor, Modal, Button, MotionButton, Pill, Tooltip, useControlMotion } from '../../design-system'
import { agentIds, agentNames, preferenceKey, type AgentId } from './agents'
import { AgentIcon, useInstallations } from './AgentPicker'
import { endpoint } from './repository'

const setup = {
  codex: ['Sign in with your ChatGPT account. Codex also supports isolated Tools in chat.', 'codex login'],
  claude: [
    'Sign in through Claude Code or configure ANTHROPIC_API_KEY for the API process.',
    'claude auth login',
  ],
  gemini: ['Sign in through Gemini CLI or configure GEMINI_API_KEY for the API process.', 'gemini'],
  opencode: [
    'Uses OpenCode with OpenAI GPT-5.4. Select OpenAI when connecting. On Apple silicon, run this command from the project folder.',
    'node_modules/opencode-darwin-arm64/bin/opencode auth login',
  ],
} as const

export function AgentConnections({
  mine,
  active,
  show,
  chosen,
  choose,
}: {
  mine: boolean
  active?: AgentId
  show: (id?: AgentId) => void
  chosen: AgentId
  choose: (id: AgentId) => void
}) {
  const { agents, checking, connected, error, refresh } = useInstallations()
  const [checks, setChecks] = useState<Partial<Record<AgentId, string>>>({})
  const [pending, wait] = useState(false)
  const { interactive, reveal } = useControlMotion()
  const controller = useRef<AbortController | null>(null)
  const [storageError, report] = useState(false)
  useEffect(() => () => controller.current?.abort(), [])
  const installed = (id: AgentId) => agents?.find((a) => a.id === id)?.installed
  async function test(id: AgentId) {
    controller.current = new AbortController()
    wait(true)
    let result = 'No response. Check sign-in and try again.'
    try {
      const response = await fetch(endpoint + '/answers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.current.signal,
        body: JSON.stringify({ agent: id, question: 'Reply only with OK.' }),
      })
      if (!response.ok) throw Error()
      const events = (await response.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
      const problem = events.find((e) => e.error)?.error
      if (problem) result = problem
      else if (events.at(-1)?.done && events.some((e) => e.text?.trim())) result = 'Verified'
    } catch {
      /* Do not surface transport internals. */
    }
    setChecks((old) => ({ ...old, [id]: result }))
    wait(false)
  }
  const visible = mine ? connected : agentIds
  const status = (id: AgentId) => {
    if (error) return 'Unavailable'
    if (!agents || agents.find((a) => a.id === id)?.checking) return 'Checking…'
    if (checks[id]) return checks[id] === 'Verified' ? 'Verified' : 'Check setup'
    if (connected.includes(id)) return 'Connected'
    return installed(id) ? 'Installed' : 'Not installed'
  }
  return (
    <motion.div {...reveal} className="wa-agents" role="group" aria-label="AI agents">
      <div className="line wa-heading">
        <strong>AI agents</strong>
        <Anchor className="quiet" href="#/agent-studio">
          Agent Studio
        </Anchor>
        <Tooltip
          className="end"
          variant="icon"
          aria-label="Refresh AI agents"
          hint="Refresh AI agents"
          onClick={() => {
            refresh()
            setChecks({})
          }}
        >
          <RefreshCw />
        </Tooltip>
      </div>
      {error && <div role="alert">Could not check agent connections. Refresh after restarting the API.</div>}
      {mine && !error && checking && <small>Checking connections…</small>}
      {!checking && !visible.length && (
        <small>No agents connected. Open All to see setup instructions.</small>
      )}
      <div className="wa-grid">
        {visible.map((id) => (
          <MotionButton
            key={id}
            {...interactive}
            className="wa-install"
            data-default={chosen === id}
            onClick={() => {
              show(id)
              report(false)
            }}
            aria-haspopup="dialog"
          >
            <AgentIcon id={id} />
            <span>
              <strong>{agentNames[id]}</strong>
              <small>
                <span data-status={status(id)}>{status(id)}</span>
                {chosen === id && <span className="wa-default"> · Default</span>}
              </small>
            </span>
          </MotionButton>
        ))}
      </div>
      {active && (
        <Modal
          size="compact"
          title={agentNames[active]}
          onClose={() => {
            show()
            report(false)
          }}
          busy={pending}
          footer={
            <>
              <Button
                variant="quiet"
                disabled={pending || !connected.includes(active) || chosen === active}
                onClick={() => {
                  try {
                    localStorage.setItem(preferenceKey, active)
                    choose(active)
                    report(false)
                  } catch {
                    report(true)
                  }
                }}
              >
                {chosen === active ? (
                  <>
                    <Check />
                    Default
                  </>
                ) : (
                  'Make default'
                )}
              </Button>
              <MotionButton
                {...interactive}
                variant="primary"
                disabled={pending || !installed(active)}
                onClick={() => test(active)}
              >
                {pending ? 'Testing…' : 'Test connection'}
              </MotionButton>
            </>
          }
        >
          <div className="pub-body wa-detail">
            <div className="line">
              <AgentIcon id={active} />
              <strong>{agentNames[active]}</strong>
              <Pill
                tone={checks[active] === 'Verified' ? 'positive' : checks[active] ? 'warning' : 'neutral'}
              >
                {status(active)}
              </Pill>
            </div>
            <small>
              {active === 'codex' ? 'AI sync · Automations · Chat · Tools' : 'AI sync · Automations · Chat'}
            </small>
            <div>{setup[active][0]}</div>
            <code>{setup[active][1]}</code>
            <small>
              Span checks for a local CLI and sign-in credentials. Testing sends “Reply only with OK.” to this
              provider without Span records. Usage may count toward your plan.
            </small>
            <small>
              The default applies to new AI sync dialogs, automations and chat sessions in this browser. Saved
              automations keep their agent.
            </small>
            {checks[active] && (
              <div role="status">
                {checks[active] === 'Verified' ? 'Connection verified.' : checks[active]}
              </div>
            )}
            {storageError && <div role="alert">This browser could not save the default.</div>}
          </div>
        </Modal>
      )}
    </motion.div>
  )
}
