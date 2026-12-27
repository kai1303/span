import type { Review } from './assessment.ts'
import { skills } from './rubric.ts'

export type Perspective = 'manager' | 'self'
export type Quarters = { earlier: string; later: string }

export function comparisonQuarters(history: Review[], selected: string): Quarters | undefined {
  const keys = [...new Set(history.map((r) => r.quarter))].sort()
  if (keys.length < 2) return
  const index = keys.indexOf(selected)
  const end = index < 0 ? keys.length - 1 : Math.max(index, 1)
  return { earlier: keys[end - 1], later: keys[end] }
}

export function compareRatings(earlier: Review, later: Review, perspective: Perspective) {
  return skills.map(({ id }) => {
    const first = earlier.ratings[id]?.[perspective]
    const second = later.ratings[id]?.[perspective]
    const delta = first === undefined || second === undefined ? undefined : second - first
    return { first, second, delta }
  })
}
