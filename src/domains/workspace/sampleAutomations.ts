import type { WorkflowVersion } from './workflowSnapshots.ts'
import { starters, type AgentProfile } from './agentProfiles.ts'
import { emptyStudio, type StudioData } from './studioRequests.ts'
import { draftAutomation, templates, type Config, type Listing } from './automation.ts'

// Example edits last for this document only. No API calls, schedules or CLI execution.
const available = [
  { id: 'github' as const, scope: 'demo/storefront', binding: 'demo-git' },
  { id: 'slack' as const, scope: 'Demo mentions', binding: 'demo-slack' },
  { id: 'googlecalendar' as const, scope: 'Demo calendar', binding: 'demo-calendar' },
]
const demo: Listing = {
  active: null,
  pending: 0,
  stage: '',
  offset: '+00:00',
  version: 1,
  available,
  profiles: { analyst: { ...starters[2], agent: 'codex' } },
  rules: [{ id: 'demo', config: draftAutomation('codex', available, templates[2]), next: null, last: null }],
}

const histories = new Map<string, WorkflowVersion[]>([
  ['demo', [{ number: 1, at: null, config: demo.rules[0].config }]],
])
export function sampleWorkflowVersions(id: string) {
  const versions = histories.get(id)
  if (!versions) throw Error('Workflow not found.')
  return structuredClone({ id, versions })
}

const studios = new Map<string, StudioData>()

export function sampleStudio(id: string) {
  if (!Object.hasOwn(demo.profiles, id)) throw Error('Agent profile not found.')
  return structuredClone({
    profile: demo.profiles[id],
    studio: studios.get(id) ?? emptyStudio,
    version: demo.version,
  })
}

export function sampleAutomations(path: string, options?: RequestInit) {
  if (options?.method) {
    const [, part, id] = path.split('/')
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : undefined
    if (part === 'profiles') {
      if (options.method === 'DELETE') {
        delete demo.profiles[id]
        studios.delete(id)
      } else {
        const key = id || crypto.randomUUID()
        demo.profiles[key] = (body.profile ?? body) as AgentProfile
        if (body.studio) studios.set(key, body.studio)
      }
    } else if (options.method === 'DELETE') {
      demo.rules = demo.rules.filter((r) => r.id !== part)
      histories.delete(part)
    } else if (body && !id) {
      const config: Config = { ...body, enabled: false }
      const key = part || crypto.randomUUID()
      const versions = histories.get(key) ?? []
      if (part && !versions.length) throw Error('Workflow not found.')
      if (JSON.stringify(versions[0]?.config) !== JSON.stringify(config)) {
        const number = (versions[0]?.number ?? 0) + 1
        histories.set(key, [{ number, at: Math.floor(Date.now() / 1000), config }, ...versions.slice(0, 19)])
      }
      if (!part) demo.rules.push({ id: key, config, next: null, last: null })
      else demo.rules = demo.rules.map((r) => (r.id === part ? { ...r, config } : r))
    } else throw Error('Runs are disabled in examples.')
    demo.version++
  }
  return { data: structuredClone(demo), tag: '"demo"' }
}
