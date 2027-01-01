import schema from './graphSchema.json' with { type: 'json' }
import em from './emGraphSchema.json' with { type: 'json' }
import { isContributor } from './identity.ts'
import type { Pattern } from './knowledge.ts'

// Roles have separate workspaces. Apply EM overrides once per document, before indexing.
export type GraphDomain = keyof typeof schema.domains | keyof typeof em.domains
const groups = isContributor ? schema.domains : { ...schema.domains, ...em.domains }
export const graphDomains = Object.keys(groups) as GraphDomain[]
export const graphTypes = new Map(
  Object.entries(groups).flatMap(([group, types]) =>
    types.map((type) => [type, group as GraphDomain] as const),
  ),
)
export const signatures: typeof schema.relationships = isContributor
  ? schema.relationships
  : [...schema.relationships, ...em.relationships]

const acronyms = new Set(['api', 'vpc', 'dns', 'slo', 'sla'])
export const graphTypeName = (type: string) =>
  acronyms.has(type) ? type.toUpperCase() : type.charAt(0).toUpperCase() + type.slice(1)

export function graphSignature(p: Pattern) {
  const verb = p.verb.replace(/ the$/, '')
  return signatures.find(
    (r) =>
      (r.verb === verb || r.aliases.includes(verb)) &&
      (r.from.includes('*') || r.from.includes(p.from)) &&
      r.to.includes(p.to) &&
      (!r.sameType || p.from === p.to),
  )
}
