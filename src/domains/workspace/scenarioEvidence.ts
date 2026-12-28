import type { RecordItem } from '../../workspace.ts'
import { active } from '../delivery/policy.ts'
import type { Dependency } from '../delivery/simulation.ts'
import { currentClaim, type Claim } from './knowledge.ts'
import { usableClaims } from './reviewedKnowledge.ts'

// Suggestions and unresolved names never gate a project. Keep inferred links read-only.
export function scenarioEdges(visible: RecordItem[], claims: Claim[], today: string): Dependency[] {
  const nodes = new Map(visible.filter(active).map((r) => [r.id, r.kind]))
  const links = new Map<string, Dependency>()
  for (const c of usableClaims(visible, claims)) {
    const { subjectId: id, objectId: source } = c
    if (
      !id ||
      !source ||
      !currentClaim(c) ||
      c.superseded ||
      (c.validFrom && c.validFrom > today) ||
      (c.validUntil && c.validUntil <= today) ||
      !['dependsOn', 'blockedBy'].includes(c.relation) ||
      nodes.get(source) !== 'project' ||
      !['project', 'commitment'].includes(nodes.get(id) ?? '')
    )
      continue
    links.set(JSON.stringify([id, source]), [id, source])
  }
  return [...links.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, pair]) => pair)
}
