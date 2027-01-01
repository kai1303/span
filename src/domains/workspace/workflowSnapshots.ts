import type { AgentProfile } from './agentProfiles.ts'
import { agentNames } from './agents.ts'
import { connected, conditions, days, frequencies, mappingFields, type Config } from './automation.ts'
import { sources, type Source } from './syncReview.ts'

export type WorkflowVersion = { number: number; at: number | null; config: Config }

function sameProfile(a?: AgentProfile, b?: AgentProfile) {
  return a?.name === b?.name && a?.agent === b?.agent && a?.instructions === b?.instructions
}

// Snapshots describe past selections. They cannot grant access to an app or agent.
export function restoreWorkflow(saved: Config, draft: Config, available: Source[]): Config {
  const sameAgents =
    saved.agent === draft.agent &&
    saved.instructions === draft.instructions &&
    sameProfile(saved.branch?.profile, draft.branch?.profile) &&
    sameProfile(saved.branch?.otherwise, draft.branch?.otherwise)
  const kept = sameAgents
    ? saved.sources.filter((s) => connected(s, available) && connected(s, draft.sources))
    : []
  return {
    ...saved,
    // Draft revisions merge patches, so explicitly remove options absent from older versions.
    layout: saved.layout,
    branch: saved.branch,
    requireApproval: saved.requireApproval,
    enabled: false,
    sources: kept,
    calendarDetails:
      saved.calendarDetails && draft.calendarDetails && kept.some((s) => s.id === 'googlecalendar'),
  }
}

function fields(c: Config) {
  const b = c.branch
  const profile = (p?: AgentProfile) => p && p.name + ' · ' + agentNames[p.agent]
  const layout = Object.entries(c.layout ?? {}).sort(([a], [b]) => a.localeCompare(b))
  return {
    Name: c.name,
    Trigger: frequencies[c.frequency],
    'Run time': c.time,
    Weekday: days[c.weekday],
    Schedule: c.enabled ? 'Enabled' : 'Paused',
    'Approval before run': c.requireApproval ? 'Required' : 'Off',
    Sources: c.sources.map((s) => sources[s.id].name + ' · ' + s.scope).join('\n') || 'None',
    'Calendar descriptions': c.calendarDetails ? 'Included' : 'Off',
    Agent: agentNames[c.agent],
    Instructions: c.instructions,
    Condition: b && conditions[b.when],
    'Conditional agent': profile(b?.profile),
    'Conditional instructions': b?.profile.instructions,
    'Shared fields': b && (b.mapping?.map((k) => mappingFields[k]).join(', ') || 'Sources only'),
    Otherwise: profile(b?.otherwise),
    'Otherwise instructions': b?.otherwise?.instructions,
    Output: c.briefing ? 'Briefing only' : 'Review suggestions',
    'Step positions': layout.map(([id, p]) => id + ' · ' + p.join(', ')).join('\n') || 'Default',
  }
}

export function versionRows(left: Config, right: Config) {
  const a = fields(left)
  const b = fields(right)
  // Scopes may look identical after reconnecting. Never print the binding.
  if (a.Sources === b.Sources && left.sources.some((s) => !connected(s, right.sources))) {
    b.Sources += '\nDifferent connection'
  }
  return (Object.keys(a) as (keyof typeof a)[])
    .filter((k) => a[k] !== undefined || b[k] !== undefined)
    .filter((k) => {
      if (a[k] !== b[k]) return true
      if (k === 'Weekday') return left.frequency === 'weekly' || right.frequency === 'weekly'
      if (k === 'Run time')
        return [left, right].some((c) => ['weekly', 'daily', 'weekdays'].includes(c.frequency))
      return true
    })
    .map((label) => ({
      label,
      left: a[label] ?? '—',
      right: b[label] ?? '—',
      changed: a[label] !== b[label],
    }))
}
