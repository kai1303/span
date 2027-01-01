import { z } from 'zod'
import type { AgentId } from '../domains/workspace/agents.ts'
import type { SkillCatalog } from '../design-system/corner/agent.ts'

export function agentSkills(endpoint: string, agent: AgentId, label: string): SkillCatalog {
  return {
    agent,
    label,
    async load(signal) {
      const response = await fetch(endpoint + '/agents/' + agent + '/skills', { cache: 'no-store', signal })
      if (!response.ok)
        throw Error((await response.json().catch(() => null))?.title || 'Could not load installed skills.')
      return z
        .array(
          z.object({
            agent: z.literal(agent),
            name: z.string().min(1).max(128),
            id: z.string().regex(/^[a-f0-9]{64}$/),
            description: z.string(),
            origin: z.string(),
          }),
        )
        .parse(await response.json())
    },
  }
}
