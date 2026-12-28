import schema from './graphSchema.json' with { type: 'json' }
import type { Pattern } from './knowledge.ts'

export type GraphDomain = keyof typeof schema.domains
export const graphDomains = Object.keys(schema.domains) as GraphDomain[]
export const graphTypes = new Map(
  graphDomains.flatMap((group) => schema.domains[group].map((type) => [type, group] as const)),
)
export const signatures = schema.relationships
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
