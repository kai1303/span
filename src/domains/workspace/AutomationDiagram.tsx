import { FileText, ListChecks, Workflow } from 'lucide-react'
import { AgentIcon } from './AgentPicker'
import { agentNames, type AgentId } from './agents'
import { colors, stateLabels, type Route } from './automationRoutes'

const outputs = [
  { id: 'Briefing', icon: <FileText />, color: '#bba4ff' },
  { id: 'Review', icon: <ListChecks />, color: '#6cd7ac' },
]

// Keep each agent on its own workflow path so shared agents never imply extra data access.
export function automationNodes(routes: Route[], fallback: AgentId, locked: boolean) {
  const steps = routes.map((route) => {
    const agent = route.rule?.config.agent ?? fallback
    const name = agentNames[agent]
    return {
      id: route.id,
      label: route.label,
      hint: route.rule ? route.hint : route.hint + ' · ' + name + ' · Template',
      caption: stateLabels[route.signal] + ' · ' + route.schedule,
      action: true,
      disabled: locked && route.signal !== 'running',
      signal: route.signal,
      color: colors[route.signal],
      icon: <Workflow />,
      targets: [route.output],
      via: {
        id: 'agent-' + route.id,
        group: agent,
        label: name,
        hint: name + ' · ' + route.label + (route.rule ? '' : ' · Template'),
        icon: <AgentIcon id={agent} />,
        color: '#ad9bff',
        action: true,
      },
    }
  })
  const destinations = outputs
    .filter((o) => routes.some((r) => r.output === o.id))
    .map((o) => ({ ...o, label: o.id, hint: 'Filter by ' + o.id.toLowerCase() + ' output' }))
  return { steps, destinations }
}
