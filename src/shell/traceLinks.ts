import { claimRelation } from '../domains/workspace/knowledge.ts'
import { claimEvidence } from '../domains/workspace/reviewedKnowledge.ts'
import type { Relation } from '../domains/workspace/knowledgeGraph.ts'
import { identifier } from '../editor/identifier.ts'
import { names } from '../workspace.ts'
import type { AgentSource } from './agentContext.ts'
import { allowTraversal, workspaceGraph } from './agentGraph.ts'

// Read each edge from the record being explored, including incoming links.
const labels: Record<Relation, [string, string]> = {
  custom: ['Related to', 'Related to'],
  blockedBy: ['Blocked by', 'Blocks'],
  committedTo: ['Committed to', 'Commitment from'],
  proposed: ['Proposed', 'Proposed by'],
  decided: ['Decided', 'Decided by'],
  inProject: ['Project', ''],
  supports: ['Objective', 'Supported by'],
  ownedBy: ['Owner', 'Owns'],
  hasParticipant: ['Participant', 'Participates in'],
  sourcedFrom: ['Source', 'Source for'],
  dependsOn: ['Depends on', 'Required by'],
  deployedTo: ['Deployed to', 'Deployment'],
  affects: ['Affected service', 'Incident'],
  causedBy: ['Caused by', 'Caused'],
  fixes: ['Fixes', 'Fixed by'],
}

export function traceLinks(source: AgentSource) {
  if (!source.item || !allowTraversal(source)) return
  const graph = workspaceGraph(source)
  const paths = graph.paths(source.item.id)
  const evidence = claimEvidence(graph.claims, new Set([source.item.id]), '')
  if (!paths.length && !evidence.length) return 'No connections found in this context.'
  function title(id: string) {
    const row = graph.records.get(id)!
    return row.title.replace(/\s+/g, ' ').trim().slice(0, 80) || identifier(row)
  }
  const lines = []
  let parent = ''
  for (const { row, path } of paths.slice(0, 8)) {
    const { from, relation, to, pattern } = path.at(-1)!
    const incoming = row.id === from
    const origin = incoming ? to : from
    if (parent !== origin) {
      lines.push((parent ? '\n' : '') + title(origin))
      parent = origin
    }
    const kind = names[row.kind]
    const label = pattern
      ? (incoming ? '← ' : '') + pattern.verb
      : labels[relation][incoming ? 1 : 0] || kind[0].toUpperCase() + kind.slice(1)
    lines.push('• ' + label + ' · ' + title(row.id))
  }
  if (paths.length > 8) lines.push('\nShowing 8 of ' + paths.length + ' connected records.')
  if (evidence.length) {
    lines.push(
      (lines.length ? '\n' : '') +
        (evidence.some((f) => f.automatic) ? 'Knowledge sources' : 'Reviewed knowledge'),
    )
    for (const fact of evidence.slice(0, 3)) {
      lines.push(
        '• ' +
          fact.subject +
          ' ' +
          claimRelation(fact) +
          ' ' +
          fact.object +
          ' · ' +
          fact.title +
          (fact.automatic ? ' · Automatic' : ' · Reviewed'),
      )
    }
  }
  return lines.join('\n')
}
