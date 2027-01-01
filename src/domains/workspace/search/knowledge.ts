import { snippet } from './snippets.ts'
import type { Entry, knowledgeMap } from '../knowledgeMap.ts'
import type { Match } from './engine.ts'

export type Graph = ReturnType<typeof knowledgeMap>
type Row = [string, string[], string[], string[]]
export type Projection = { rows: Row[]; digest: () => Promise<string> }

// Use the same reviewed graph as Explorer. Never serialize records, graph IDs,
// raw messages, source URLs or the review queue into a search request.
export function projectKnowledge(model: Graph): Projection {
  const aliases = new Map<string, Set<string>>()
  for (const edge of model.links) {
    for (const claim of edge.evidence) {
      for (const name of claim.definition?.aliases ?? []) {
        for (const id of [edge.from, edge.to]) {
          if (!aliases.has(id)) aliases.set(id, new Set())
          aliases.get(id)!.add(name)
        }
      }
    }
  }
  const rows: Row[] = model.all.map((e) => {
    const infra = model.infrastructure.get(e.id)
    const links = model.neighbors.get(e.id)!.map((n) => n.label + ' ' + model.entries.get(n.id)!.label)
    const { claim } = e
    const labels = [...(e.aliases ?? []), ...(aliases.get(e.id) ?? []), ...(claim?.definition?.aliases ?? [])]
    const text = [
      claim?.quote,
      claim?.title,
      e.type === 'factory lesson' ? e.factorySummary : undefined,
      ...links,
    ]
    const meta = [
      e.type,
      e.group,
      e.branch,
      claim?.pattern?.from,
      claim?.pattern?.to,
      infra?.cluster,
      infra?.namespace,
      infra?.environment,
    ]
    return [e.label, labels, text.filter((s): s is string => !!s), meta.filter((s): s is string => !!s)]
  })
  let digest: Promise<string> | undefined
  return {
    rows,
    digest: () =>
      (digest ??= crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(JSON.stringify(rows)))
        .then((bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join(''))),
  }
}

export function graphQuery(value: string) {
  const q = value.trim()
  return /^who owns .+/i.test(q) ? q.replace(/^who owns (?:the )?/i, 'owns ').replace(/\?$/, '') : q
}

export type KnowledgeHit = { node: Entry; detail: string; terms: string[] }
export function knowledgeResults(
  model: Graph,
  projection: Projection,
  query: string,
  matches?: Match[],
): KnowledgeHit[] {
  const q = graphQuery(query).toLowerCase()
  const phrases = Array.from(q.matchAll(/["“]([^"”]+)["”]/gu), (m) => m[1].trim())
  const text = q.replace(/["“”]/gu, '')
  const words = text.split(/\s+/).filter(Boolean)
  const ownership = /^who owns .+/i.test(query.trim())
  const candidates: Match[] = matches ?? model.all.map((_, i) => ({ id: String(i), _rankingScore: 0 }))
  const hits = candidates.flatMap(({ id, _rankingScore, passage }) => {
    const node = model.all[Number(id)]
    if (!node) return []
    // A participant may own a different project. Match the verb and target
    // on a single edge before showing anyone as the owner.
    if (ownership) {
      const targets = model.neighbors
        .get(node.id)!
        .filter((n) => n.label === 'Owns')
        .map((n) => model.entries.get(n.id)!.label)
      const target =
        targets.find((label) => label.toLowerCase() === text.slice(5)) ??
        targets.find(
          (label) =>
            words.slice(1).every((w) => label.toLowerCase().includes(w)) &&
            phrases.every((p) => label.toLowerCase().includes(p)),
        )
      if (!target) return []
      return [
        {
          node,
          detail: 'Owns ' + target,
          terms: words,
          rank: target.toLowerCase() === text.slice(5) ? 0 : 1,
          score: _rankingScore,
        },
      ]
    }
    const [title, aliases, passages, metadata] = projection.rows[Number(id)]
    const fields = [title, ...aliases, ...passages, ...metadata].map((s) => s.toLowerCase())
    if (!phrases.every((p) => fields.some((s) => s.includes(p)))) return []
    if (!matches && !words.every((w) => fields.some((s) => s.includes(w)))) return []
    const rank = fields[0] === text ? 0 : aliases.some((a) => a.toLowerCase() === text) ? 1 : 2
    const detail =
      snippet(passages, words, passage) ??
      snippet(aliases, words) ??
      (text ? node.claim?.quote : passages[0]) ??
      node.branch
    return [{ node, detail, terms: words, rank, score: _rankingScore }]
  })
  return matches ? hits : hits.sort((a, b) => a.rank - b.rank || b.score - a.score)
}
