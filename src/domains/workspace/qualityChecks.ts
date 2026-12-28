import type { RecordItem } from '../../workspace.ts'
import { claimRelation, type Claim } from './knowledge.ts'
import type { Entry } from './knowledgeMap.ts'
import type { Model } from './knowledgeTrace.ts'
import { claimVisible, savedConflict } from './reviewedKnowledge.ts'

export const checks = ['Conflicts', 'Duplicates', 'Ownership', 'Age'] as const
export type Check = (typeof checks)[number]
export type Finding = {
  id: string
  check: Check
  title: string
  detail: string
  entries: Entry[]
  claims: Claim[]
}

const assetTypes = new Set(['project', 'service', 'component', 'api', 'repository', 'database'])
const reviewDays = 90
const dayMs = 86_400_000
const comparable = new Set([...assetTypes, 'environment', 'team', 'department', 'topic', 'concept'])
const kind = (e: Entry) => e.row?.kind ?? e.type
const normalized = (s: string) =>
  s
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/gu, ' ')

// Deliberately narrow. Flag punctuation and simple plural variants for human comparison.
// Keep versions, numbers and meaningful punctuation such as C++ or C# distinct.
function fingerprint(e: Entry) {
  const label = normalized(e.label).replace(/\b([a-z]{5,})s\b/g, (word, stem) =>
    /(ss|us|is)$/.test(word) ? word : stem,
  )
  return JSON.stringify([kind(e), label])
}

function collect<T>(groups: Map<string, T[]>, key: string, value: T) {
  const list = groups.get(key)
  if (list) list.push(value)
  else groups.set(key, [value])
}

// Use local calendar days for the age check. observedAt is source discovery,
// never the date a relationship took effect or proof it has expired.
export function knowledgeQuality(model: Model, raw: Claim[], today: string) {
  const issues: Finding[] = []
  const records = new Map<string, RecordItem>()
  const assets: Entry[] = []
  const similar = new Map<string, Entry[]>()
  for (const e of model.all) {
    if (e.row) records.set(e.id, e.row)
    if (e.source || e.claim || !e.label.trim() || (e.row && !e.row.title.trim())) continue
    if (comparable.has(kind(e))) collect(similar, fingerprint(e), e)
    if (assetTypes.has(kind(e)) && e.row?.status !== 'Completed' && e.row?.status !== 'Canceled')
      assets.push(e)
  }
  const conflicts = new Map<string, Claim[]>()
  for (const c of raw) {
    if (!claimVisible(records, c)) continue
    if (!c.conflict && !savedConflict(records, c)) continue
    const alias = c.definition?.builtin === 'alsoKnownAs'
    const name = alias ? c.object : (c.canonicalSubject ?? c.subject)
    collect(conflicts, JSON.stringify([c.pattern?.from, claimRelation(c), normalized(name)]), c)
  }
  for (const [key, claims] of conflicts) {
    const first = claims[0]
    const alias = first.definition?.builtin === 'alsoKnownAs'
    const saved = claims.some((c) => savedConflict(records, c))
    const entry = first.subjectId && model.entries.get(first.subjectId)
    issues.push({
      id: 'conflict:' + key,
      check: 'Conflicts',
      title: alias ? first.object : first.subject,
      detail: saved
        ? 'The saved record disagrees with the extracted link. Saved fields take priority.'
        : alias
          ? 'This alias has competing or chained names. Compare the original sources.'
          : 'The sources disagree on an assignment. Review the dates and wording.',
      entries: entry ? [entry] : [],
      claims,
    })
  }
  for (const [key, entries] of similar) {
    if (entries.length < 2) continue
    issues.push({
      id: 'duplicate:' + key,
      check: 'Duplicates',
      title: [...new Set(entries.map((e) => e.label))].join(' / '),
      detail:
        entries.length +
        ' ' +
        entries[0].type +
        ' entries have similar names. Compare their connections before treating them as the same entity.',
      entries,
      claims: [],
    })
  }
  const owned = new Set<string>()
  const day = Date.parse(today)
  const aged: Finding[] = []
  for (const link of model.links) {
    if (link.relation === 'ownedBy') owned.add(link.from)
    if (link.predicate === 'maintains' || link.predicate === 'responsibleFor') owned.add(link.to)
    if (!link.evidence.length) continue
    const from = model.entries.get(link.from)!,
      to = model.entries.get(link.to)!
    if (from.source || to.source) continue
    const latest = Math.max(...link.evidence.map((c) => c.observedAt))
    if (!Number.isFinite(latest) || latest <= 0) continue
    const observed = new Date(latest * 1000)
    const date = Date.UTC(observed.getFullYear(), observed.getMonth(), observed.getDate())
    const age = (day - date) / dayMs
    if (!Number.isFinite(age) || age < reviewDays) continue
    // A scheduled transition can take effect long after it was first seen.
    if (link.evidence.some((c) => c.validFrom && day - Date.parse(c.validFrom) < reviewDays * dayMs)) continue
    aged.push({
      id: JSON.stringify(['age', from.id, link.labels[0], to.id]),
      check: 'Age',
      title: [from.label, link.labels[0], to.label].join(' '),
      detail: 'Newest evidence first observed ' + age + ' days ago. Verify the link before relying on it.',
      entries: [from, to],
      claims: link.evidence.slice().sort((a, b) => b.observedAt - a.observedAt),
    })
  }
  for (const entry of assets) {
    if (owned.has(entry.id)) continue
    issues.push({
      id: 'owner:' + entry.id,
      check: 'Ownership',
      title: entry.label,
      detail: 'No owner or maintainer is linked to this ' + (entry.type === 'api' ? 'API' : entry.type) + '.',
      entries: [entry],
      claims: [],
    })
  }
  issues.push(...aged)
  const counts = Object.fromEntries(
    checks.map((key) => [key, issues.filter((i) => i.check === key).length]),
  ) as Record<Check, number>
  return { issues, counts }
}
