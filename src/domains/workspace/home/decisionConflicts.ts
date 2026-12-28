import type { RecordItem } from '../../../workspace.ts'
import { graphSignature } from '../graphSchema.ts'
import type { Claim } from '../knowledge.ts'

export type BriefingEvidence = { title: string; detail: string; records: RecordItem[]; claims: Claim[] }
const normalize = (s: string) =>
  s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]$/, '')
const opposites = [
  ['enable', 'disable'],
  ['approve', 'reject'],
  ['adopt', 'drop'],
  ['allow', 'prohibit'],
  ['keep', 'remove'],
  ['launch', 'cancel'],
  ['accept', 'decline'],
  ['ship', 'postpone'],
]

// Require an identical target and opposing actions. Never treat two different
// decisions by one team as mutually exclusive on that basis alone.
function action(text: string) {
  const value = normalize(text).replace(/^(?:we )?(?:decided |agreed )?(?:to )?/, '')
  const match = /^(not to |do not |not )?([a-z]+) (.+)$/.exec(value)
  if (!match || /[?!;]|\b(if|unless|except|maybe|might|could|or)\b/.test(match[3])) return
  const [, negation, verb, target] = match
  const pair = opposites.find((p) => p.includes(verb))
  if (!pair && !['use', 'deploy', 'release', 'migrate', 'require', 'publish', 'support'].includes(verb))
    return
  return {
    key: (pair?.[0] ?? verb) + ' ' + target,
    positive: negation ? pair?.[1] === verb : pair?.[1] !== verb,
  }
}

export function decisionConflicts(records: Map<string, RecordItem>, claims: Claim[]) {
  const results = new Map<string, BriefingEvidence>()
  const replaced = new Set<string>()
  const builtin = (c: Claim) => c.pattern && graphSignature(c.pattern)?.id
  for (const c of claims) {
    if (
      builtin(c) === 'supersedes' &&
      c.pattern?.from === 'decision' &&
      c.objectId &&
      c.subjectId &&
      records.get(c.subjectId)?.status !== 'Canceled'
    )
      replaced.add(c.objectId)
  }
  const eligible = (r: RecordItem) => r.kind === 'decision' && r.status !== 'Canceled' && !replaced.has(r.id)
  const pairKey = (ids: string[]) => JSON.stringify(ids.sort())
  for (const c of claims) {
    if (builtin(c) !== 'conflictsWith') continue
    const rows = [c.subjectId, c.objectId].flatMap((id) => (id && records.has(id) ? [records.get(id)!] : []))
    if (!rows.every(eligible)) continue
    const key = pairKey([c.subjectId || normalize(c.subject), c.objectId || normalize(c.object)])
    const existing = results.get(key)
    if (existing) existing.claims.push(c)
    else
      results.set(key, {
        title: c.subject + ' ↔ ' + c.object,
        detail: 'Sources explicitly describe a conflict. Check which decision applies.',
        records: rows,
        claims: [c],
      })
  }
  type Side = { text: string; row?: RecordItem; claims: Claim[] }
  const sides = new Map<string, Map<boolean, Side>>()
  function compare(scope: string, text: string, side: Side) {
    const parsed = action(text)
    if (!parsed) return
    const key = JSON.stringify([scope, parsed.key])
    const group = sides.get(key) ?? new Map<boolean, Side>()
    const same = group.get(parsed.positive)
    if (same) same.claims.push(...side.claims)
    else group.set(parsed.positive, side)
    sides.set(key, group)
  }
  for (const r of records.values()) {
    if (!eligible(r) || r.status !== 'Completed') continue
    const scope = 'project:' + (r.projectId || '')
    const text = r.rationale?.split(/\.(?:\s|$)|\n/)[0].trim() || ''
    if (action(text)) compare(scope + ':' + normalize(r.title), text, { row: r, text, claims: [] })
    else compare(scope, r.title, { row: r, text: r.title, claims: [] })
  }
  for (const c of claims) {
    if (c.relation !== 'decided' || (c.objectId && replaced.has(c.objectId))) continue
    const row = c.objectId ? records.get(c.objectId) : undefined
    if (row?.status === 'Canceled') continue
    compare('actor:' + (c.subjectId || normalize(c.canonicalSubject || c.subject)), c.object, {
      row,
      text: c.object,
      claims: [c],
    })
  }
  for (const [key, group] of sides) {
    const left = group.get(true),
      right = group.get(false)
    if (!left || !right) continue
    const rows = [left.row, right.row].filter((r): r is RecordItem => !!r)
    const id = rows.length === 2 ? pairKey(rows.map((r) => r.id)) : key
    if (!results.has(id))
      results.set(id, {
        title: left.text + ' ↔ ' + right.text,
        detail: 'Possible conflict. Compare the outcomes and confirm which one applies.',
        records: rows,
        claims: [...left.claims, ...right.claims],
      })
  }
  return results
}
