import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { AgentIcon } from './AgentPicker'
import { agentNames, type AgentId } from './agents'
import { colors, stateLabels, type Route } from './automationRoutes'

const outputs = [
  { id: 'Briefing', icon: <TwoToneIcon {...workspaceGlyphs.file} size="auto" />, color: '#bba4ff' },
  { id: 'Review', icon: <TwoToneIcon {...workspaceGlyphs.tasks} size="auto" />, color: '#6cd7ac' },
]

// Keep each agent on its own workflow path so shared agents never imply extra data access.
export function automationNodes(routes: Route[], fallback: AgentId, locked: boolean) {
  const steps = routes.map((route) => {
    const agent = route.rule?.config.agent ?? fallback
    const name = agentNames[agent]
    const branch = route.rule?.config.branch
    const extra = branch
      ? ' · Conditional ' +
        branch.profile.name +
        ' (' +
        agentNames[branch.profile.agent] +
        ')' +
        (branch.otherwise ? ' · Otherwise ' + branch.otherwise.name : '')
      : ''
    return {
      id: route.id,
      label: route.label,
      hint: route.rule ? route.hint + extra : route.hint + ' · ' + name + ' · Template',
      caption:
        (route.rule?.approval ? 'Needs approval' : stateLabels[route.signal]) +
        (branch?.otherwise ? ' · 2 paths' : branch ? ' · 2 agents' : '') +
        ' · ' +
        route.schedule,
      action: true,
      disabled: locked && route.signal !== 'running',
      signal: route.signal,
      color: colors[route.signal],
      icon: <TwoToneIcon {...workspaceGlyphs.infrastructure} size="auto" />,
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
