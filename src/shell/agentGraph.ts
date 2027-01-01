import { usableClaims } from '../domains/workspace/reviewedKnowledge.ts'
import { isOneOnOne } from '../domains/people/domain.ts'
import { reportable } from '../domains/insights/privacy.ts'
import { knowledgeGraph, type Relation, type Relationship } from '../domains/workspace/knowledgeGraph.ts'
import { identifier } from '../editor/identifier.ts'
import { names, type RecordItem } from '../workspace.ts'
import type { AgentSource } from './agentContext.ts'

const keywords: Partial<Record<Relation, RegExp>> = {
  blockedBy: /\b(block\w*|upstream|delay\w*)\b/,
  committedTo: /\b(commit\w*|promis\w*)\b/,
  decided: /\b(decid\w*|decision\w*)\b/,
  proposed: /\b(propos\w*|suggest\w*)\b/,
  ownedBy: /\b(who|owns?|owners?|responsible)\b/,
  hasParticipant: /\b(participants?|attendees?|people)\b/,
  supports: /\b(goals?|objectives?|supports?|okr)\b/,
  dependsOn: /\b(depend\w*|block\w*|upstream|downstream)\b/,
  sourcedFrom: /\b(sources?|origins?)\b/,
  causedBy: /\b(caus\w*|trigger\w*)\b/,
  fixes: /\b(fix\w*|resolv\w*|patch\w*)\b/,
}

function matchQuestion(question: string) {
  const text = question.toLowerCase()
  const common = /^(the|and|who|what|which|does|are|this|that|its|for|with|from|how|can|have)$/
  const terms = new Set(
    text
      .match(/[\p{L}\d-]{3,}/gu)
      ?.filter((term) => !common.test(term))
      .slice(0, 20),
  )
  return (row: RecordItem, edge?: Relationship) => {
    const label = [identifier(row), row.title, names[row.kind], row.kind].join(' ').toLowerCase()
    const words = new Set(label.match(/[\p{L}\d-]{3,}/gu))
    let score = 0
    if (edge && (edge.to === row.id || ['dependsOn', 'fixes', 'causedBy'].includes(edge.relation))) {
      if (keywords[edge.relation]?.test(text)) score += 2
    }
    if (edge?.pattern && [edge.pattern.verb, ...(edge.aliases ?? [])].some((word) => text.includes(word)))
      score += 2
    for (const term of terms) {
      if (words.has(term) || (term.endsWith('s') && words.has(term.slice(0, -1)))) score++
    }
    return score
  }
}

export function allowTraversal({ page, item, view }: AgentSource) {
  if (!item && page.key === 'blogs') return false
  if (page.key === 'knowledge' && view?.layout === 'Quality') return false
  if (page.group === 'Insights' || (page.memberTab && page.memberTab !== 'overview')) return false
  return (
    !item ||
    (!isOneOnOne(item) &&
      !['growth', 'pulse', 'report', 'delegation', 'candidate', 'position'].includes(item.kind))
  )
}

export function workspaceGraph(source: AgentSource) {
  const { item, items } = source
  const snapshot = items.map((row) => (row.id === item?.id ? item : row))
  // Exclude private records and their descendants. Owners are endpoints, never bridges to unrelated work.
  const visible = [...reportable(snapshot), ...snapshot.filter((row) => row.kind === 'person')]
  const claims = allowTraversal(source) && source.claims?.length ? usableClaims(visible, source.claims) : []
  const graph = knowledgeGraph(visible, claims)
  const paths = (id: string) =>
    graph.paths(id, 3, (row) => row.kind !== 'person' && row.kind !== 'stakeholder')
  return { ...graph, paths, claims }
}

export function agentGraph(
  source: AgentSource,
  question: string,
  selected: RecordItem[],
  scope: RecordItem[],
) {
  const { item } = source
  const match = matchQuestion(question)
  const graph = workspaceGraph(source)
  const ranked = scope
    .map((row) => ({
      row,
      score: match(row),
      picked: Number(source.picked?.has(row.id) ?? false),
      visible: Number(source.visible?.has(row.id) ?? false),
    }))
    .sort((a, b) => b.score - a.score || b.picked - a.picked || b.visible - a.visible)
  const rows = new Set(selected)
  if (!source.briefing && allowTraversal(source)) {
    const roots = item ? [item, ...selected] : [...selected]
    if (!roots.length) {
      for (const { row, score } of ranked.slice(0, 3)) {
        if (!score || score < ranked[0].score) break
        roots.push(row)
      }
    }
    for (const root of roots) {
      if (!graph.records.has(root.id)) continue
      if (root !== item) rows.add(root)
      const matches = graph
        .paths(root.id)
        .map(({ row, path }) => {
          const edge = path.at(-1)!
          const directEvent =
            path.length === 1 && ['affects', 'deployedTo', 'causedBy', 'fixes'].includes(edge.relation)
          const score = selected.includes(row) ? Infinity : match(row, edge) + Number(directEvent)
          return { path, score }
        })
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score || a.path.length - b.path.length)
      for (const { path } of matches) {
        // Include every intermediate record before its destination.
        for (const edge of path) {
          for (const id of [edge.from, edge.to]) {
            if (id !== item?.id) rows.add(graph.records.get(id)!)
          }
        }
      }
    }
  }
  // Only anchor quotes to the current record, mentions and matched paths.
  const anchors = new Set([...rows].slice(0, 4).map((row) => row.id))
  if (item) anchors.add(item.id)
  for (const { row } of ranked) rows.add(row)
  return {
    rows: [...rows],
    scoped: new Set([...selected, ...scope]),
    edges: graph.edges,
    claims: graph.claims,
    anchors,
  }
}
