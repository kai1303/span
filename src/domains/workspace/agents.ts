import { isContributor } from './identity.ts'
export const agentNames = {
  codex: 'Codex',
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
} as const
export type AgentId = keyof typeof agentNames
export const agentIds = Object.keys(agentNames) as AgentId[]
export const preferenceKey = isContributor ? 'workspace.ic.default-agent.v1' : 'workspace.default-agent.v1'
export function defaultAgent(): AgentId {
  try {
    const id = localStorage.getItem(preferenceKey)
    if (id && Object.hasOwn(agentNames, id)) return id as AgentId
  } catch {
    /* Browser storage is optional. */
  }
  return 'codex'
}
