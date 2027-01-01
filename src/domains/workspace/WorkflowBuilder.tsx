import { AutomationModes } from './AutomationModes'
import { useEffect, useRef, useState } from 'react'
import { Anchor, ConnectionMap, Notice, useControlMotion } from '../../design-system'
import { motion } from 'motion/react'
import type { ExtensionProps } from '../../shell/extensions'
import { Automations, useAutomationBoard } from './Automations'
import { applyProfile } from './agentProfiles'
import { automationNodes } from './AutomationDiagram'
import { automationRoutes } from './automationRoutes'
import { draftAutomation } from './automation'
import { IntegrationLogo } from './IntegrationLogo'
import { sources } from './syncReview'
import { defaultAgent } from './agents'
import { example } from './repository'
import './integrations.css'

export default function WorkflowBuilder({ query }: ExtensionProps) {
  const board = useAutomationBoard(false, true)
  const { data, busy, pending } = board
  const { reveal } = useControlMotion()
  const [selected, select] = useState('')
  const requested = new URLSearchParams(query).get('profile')
  const profile =
    requested && data?.profiles && Object.hasOwn(data.profiles, requested)
      ? data.profiles[requested]
      : undefined
  const opened = useRef('')
  useEffect(() => {
    if (!requested || !profile || opened.current === requested || busy || pending) return
    opened.current = requested
    board.open({ type: 'edit', initial: applyProfile(draftAutomation(profile.agent, []), profile) })
  }, [requested, profile, busy, pending, board])
  const routes = data?.rules.length ? automationRoutes(data) : []
  const { steps, destinations } = automationNodes(routes, defaultAgent(), busy || pending)
  const inputs = [...new Set(routes.flatMap((r) => r.inputs))].map((id) => ({
    id,
    label: sources[id].name,
    state: 'connected' as const,
    flowing: false,
    icon: <IntegrationLogo id={id} />,
    targets: routes.filter((r) => r.inputs.includes(id)).map((r) => r.id),
  }))
  return (
    <motion.div {...reveal} className="ic-page workflow-page">
      <div className="line auto-heading">
        <Anchor className="pill action" href="#/agent-studio">
          Agent Studio
        </Anchor>
        <Anchor className="quiet end" href="#/integrations">
          Manage connections
        </Anchor>
      </div>
      {example && (
        <Notice>Example workflows stay paused and reset on reload. No providers are called.</Notice>
      )}
      {requested && data && !profile && (
        <Notice role="alert">This profile is no longer available. Choose another in Agent Studio.</Notice>
      )}
      <AutomationModes board={board}>
        {!!routes.length && (
          <ConnectionMap
            label="Workflow connections"
            columns={['Sources', 'Agent', 'Workflow', 'Output']}
            selected={selected}
            steps={steps}
            destinations={destinations}
            sources={inputs}
            onSelect={(key) => {
              if (key === 'Review' || key === 'Briefing') return select(selected === key ? '' : key)
              const route = routes.find((r) => r.id === key || 'agent-' + r.id === key)
              if (route?.rule) {
                if (!busy && !pending) {
                  if (route.rule.approval) board.open({ type: 'run', rule: route.rule })
                  else board.edit(route.rule)
                }
                return
              }
              location.hash = '/integrations'
            }}
          />
        )}
      </AutomationModes>
      <Automations
        builder
        board={board}
        selected={selected}
        clear={() => select('')}
        review={() => {
          location.hash = '/integrations?view=review'
        }}
      />
    </motion.div>
  )
}
