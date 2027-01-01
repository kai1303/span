import type { AgentId } from './agents.ts'
import type { Config } from './automation.ts'

export type AgentProfile = { name: string; agent: AgentId; instructions: string }
export type Profiles = Record<string, AgentProfile>

export const starters = [
  {
    name: 'Code reviewer',
    instructions:
      'Look for open pull requests missing review, unresolved feedback and explicit testing gaps. Cite the pull request and identify the next review step.',
  },
  {
    name: 'SRE investigator',
    instructions:
      'Group active incidents and alerts by service. Highlight explicit impact, unresolved questions and the next checks. Separate suspected causes from confirmed evidence.',
  },
  {
    name: 'Engineering analyst',
    instructions:
      'Find delivery risks, blocked work and overdue decisions. For each finding include the evidence, likely impact and one practical next step.',
  },
  {
    name: 'Product researcher',
    instructions:
      'Group customer feedback by recurring need. Distinguish direct requests from inferences. Cite the supporting records and highlight gaps in the evidence.',
  },
  {
    name: 'Executive assistant',
    instructions:
      'Identify upcoming meetings, open commitments and requests for a reply. Prioritize deadlines and suggest the next action without making commitments.',
  },
]

export function applyProfile(config: Config, profile: AgentProfile): Config {
  return {
    ...config,
    name: config.name || profile.name,
    agent: profile.agent,
    instructions: profile.instructions,
    enabled: false,
    calendarDetails: false,
    sources: [],
  }
}

export function profileProblem(draft: AgentProfile, profiles: Profiles, id?: string) {
  if (!draft.name.trim() || !draft.instructions.trim()) return 'Enter a name and instructions.'
  if (
    Object.entries(profiles).some(
      ([key, p]) => key !== id && p.name.toLowerCase() === draft.name.trim().toLowerCase(),
    )
  )
    return 'Choose a different agent name.'
  return ''
}
