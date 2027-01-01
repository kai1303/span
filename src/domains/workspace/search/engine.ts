import type { Passage } from './snippets.ts'
import MiniSearch from 'minisearch'
import { identifier } from '../../../editor/identifier.ts'
import { names, type RecordItem } from '../../../workspace.ts'
import { hasWorkflow } from '../../../collections/filters.ts'
import { isHiring } from '../../hiring/model.ts'

function documentFor(row: RecordItem, byId: Map<string, RecordItem>) {
  const people = [row.owner, ...(row.people ?? [])]
  const links = [
    row.projectId,
    ...people,
    row.objectiveId,
    row.sourceId,
    row.incident?.serviceId,
    row.deployment?.serviceId,
  ]
  const code = identifier(row)
  const text = [row.summary, row.body, row.rationale, ...(row.comments ?? []).map((c) => c.body)].filter(
    Boolean,
  )
  const metadata = [
    names[row.kind],
    row.category,
    row.role,
    row.health,
    row.priority,
    hasWorkflow(row.kind) ? row.status : undefined,
    ...(row.labels ?? []),
    row.incident?.severity,
    row.service?.teamName,
    row.deployment?.revision,
    ...links.map((id) => id && byId.get(id)?.title),
  ].filter(Boolean)
  const entry = {
    row,
    people,
    code,
    text: text.filter((v): v is string => !!v),
    title: row.title.toLowerCase(),
    ids: [row.id, code, code.replaceAll('-', '')].map((id) => id.toLowerCase()),
    content: [...text, ...metadata]
      .filter((v): v is string => !!v)
      .map((text) => ({ text, lower: text.toLowerCase() })),
  }
  return {
    entry,
    document: {
      id: row.id,
      title: row.title,
      identifiers: entry.ids.join(' '),
      text: text.join('\n'),
      metadata: metadata.join('\n'),
    },
  }
}

export type Entry = ReturnType<typeof documentFor>['entry']

export type Match = { id: string; _rankingScore: number; passage?: Passage }

export function buildEngine(records: RecordItem[]) {
  // Resolve references only after removing private records, including their titles.
  const byId = new Map(records.filter((r) => !isHiring(r)).map((r) => [r.id, r]))
  const entries = new Map<string, Entry>()
  let fallback: MiniSearch | undefined
  function offline() {
    if (fallback) return fallback
    const engine = new MiniSearch({
      fields: ['title', 'identifiers', 'text', 'metadata'],
      searchOptions: {
        combineWith: 'AND',
        boost: { title: 5, identifiers: 3, text: 2 },
        prefix: true,
        fuzzy: (word) => (word.length >= 5 && word.length <= 32 ? 1 : false),
      },
    })
    for (const row of byId.values()) {
      engine.add(documentFor(row, byId).document)
    }
    fallback = engine
    return engine
  }
  for (const row of byId.values()) entries.set(row.id, documentFor(row, byId).entry)
  function search(value: string, matches?: Match[]) {
    const query = value.trim().toLowerCase()
    if (!query && !matches)
      return Array.from(entries.values(), (entry) => ({
        entry,
        terms: [] as string[],
        score: 0,
        rank: 0,
        passage: undefined,
      }))
    const phrases = Array.from(query.matchAll(/["“]([^"”]+)["”]/gu), (match) => match[1].trim())
    const text = query.replace(/["“”]/gu, '').trim()
    const words = text ? text.split(/\s+/) : []
    const candidates: { id: string; terms: string[]; score: number; passage?: Passage }[] =
      matches?.map(({ id, _rankingScore, passage }) => ({
        id,
        terms: words,
        score: _rankingScore,
        passage,
      })) ?? offline().search(text)
    return candidates.flatMap(({ id, terms, score, passage }) => {
      const entry = entries.get(id)
      if (!entry) return []
      // A phrase must occur in one field or one comment, never across their boundaries.
      if (
        !phrases.every(
          (p) =>
            entry.title.includes(p) ||
            entry.ids.some((s) => s.includes(p)) ||
            entry.content.some((part) => part.lower.includes(p)),
        )
      )
        return []
      const rank = entry.ids.includes(text)
        ? 0
        : entry.title === text
          ? 1
          : words.every((t) => entry.title.includes(t)) || terms.every((t) => entry.title.includes(t))
            ? 2
            : 3
      return [{ entry, terms, score, rank, passage }]
    })
  }
  return { byId, search }
}
