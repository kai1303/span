import type { RecordItem } from '../../../../workspace.ts'
import { evidenceFor } from '../queries.ts'
import { skills, type SkillId } from './rubric.ts'

export type Rating = { self?: number; selfNote?: string; manager?: number; note: string; record?: string }
export type Review = {
  submission?: string
  quarter: string
  target: number
  ratings: Partial<Record<SkillId, Rating>>
}

export function quarterKey(day: string, offset = 0) {
  const n = Number(day.slice(0, 4)) * 4 + Math.floor((Number(day.slice(5, 7)) - 1) / 3) + offset
  return Math.floor(n / 4) + '-Q' + ((n % 4) + 1)
}

export function period(key: string) {
  return key.split('-').reverse().join(' ')
}

export function availablePeriods(history: Review[], today: string) {
  const used = new Set(history.map((r) => r.quarter))
  return Array.from({ length: 8 }, (_, i) => quarterKey(today, -i)).filter((key) => !used.has(key))
}

export function withReview(history: Review[], review: Review) {
  return [...history.filter((r) => r.quarter !== review.quarter), review].sort((a, b) =>
    b.quarter.localeCompare(a.quarter),
  )
}

export function assessmentError({ ratings, target }: Review) {
  if (!target) return 'Choose a target level.'
  let count = 0
  for (const { id, name } of skills) {
    const row = ratings[id]
    if (!row) continue
    if (!row.self && !row.manager) return 'Choose a rating or clear the evidence for ' + name + '.'
    if (!row.note.trim() && (!row.selfNote || row.manager)) return 'Add an example for ' + name + '.'
    count++
  }
  return count ? '' : 'Add a self or manager rating to start.'
}

export function updateRating(review: Review, key: SkillId, patch: Partial<Rating>) {
  const ratings = { ...review.ratings }
  const row = { note: '', ...ratings[key], ...patch }
  if (row.self || row.manager || row.note || row.record) ratings[key] = row
  else delete ratings[key]
  return { ...review, ratings }
}

export function evidenceOptions(items: RecordItem[], person: RecordItem) {
  const linked = evidenceFor(items, { ...person, people: [person.id] })
  const shared = items.filter((r) =>
    ['document', 'decision', 'incident', 'project', 'issue', 'commitment'].includes(r.kind),
  )
  return [...new Set([...linked, ...shared])]
}
