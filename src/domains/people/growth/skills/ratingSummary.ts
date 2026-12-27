import { period, type Review } from './assessment.ts'
import { compareRatings, type Perspective } from './comparison.ts'
import { skills } from './rubric.ts'

type Row = { first?: number; second?: number; delta?: number }
type Group = { title: string; tone: 'mint' | 'blue' | 'amber' | 'muted'; indices: number[] }

function targetBand(gap: number) {
  if (gap > 0) return 'Above target'
  if (gap === 0) return 'At target'
  return ['One level', 'Two levels', 'Three levels', 'Four levels'][-gap - 1] + ' below'
}

export function ratingSummary(review: Review, earlier?: Review, perspective: Perspective = 'manager') {
  const rows: Row[] = earlier
    ? compareRatings(earlier, review, perspective)
    : skills.map(({ id }) => {
        const row = review.ratings[id]
        return {
          first: row?.self,
          second: row?.manager,
          delta: row?.manager === undefined ? undefined : row.manager - review.target,
        }
      })
  const groups: Group[] = []
  function group(title: string, tone: Group['tone'], matches: (value: number | undefined) => boolean) {
    const indices = rows.flatMap(({ delta }, i) => (matches(delta) ? [i] : []))
    if (indices.length) groups.push({ title, tone, indices })
  }

  const scores = rows.flatMap((row) => (row.delta === undefined ? [] : [row.delta]))
  const met = scores.filter((delta) => (earlier ? delta > 0 : delta >= 0)).length
  if (earlier) {
    group('Increased', 'mint', (d) => d !== undefined && d > 0)
    group('Unchanged', 'blue', (d) => d === 0)
    group('Decreased', 'amber', (d) => d !== undefined && d < 0)
  } else {
    const bands = [...new Set(scores.map((delta) => Math.min(1, delta)))].sort((a, b) => b - a)
    for (const gap of bands) {
      group(
        targetBand(gap),
        gap >= 0 ? 'mint' : gap === -1 ? 'blue' : 'amber',
        (d) => d !== undefined && Math.min(1, d) === gap,
      )
    }
  }
  if (earlier) {
    const missing = rows.filter((row) => row.delta === undefined)
    const quarter = missing.every((r) => r.second !== undefined)
      ? earlier
      : missing.every((r) => r.first !== undefined)
        ? review
        : undefined
    group(
      quarter ? 'No rating in ' + period(quarter.quarter) : 'Missing a rating',
      'muted',
      (d) => d === undefined,
    )
  } else {
    group('Manager unrated', 'muted', (d) => d === undefined)
  }
  const caption = earlier ? 'increased' : scores.some((d) => d > 0) ? 'met target' : 'at target'
  const summary = scores.length
    ? { value: met + '/' + scores.length, caption }
    : { value: '—', caption: earlier ? 'no pairs' : 'unrated' }
  return { rows, groups, summary, rated: scores.length }
}

// Start with the largest recorded difference. Never rank a missing rating as a zero.
export function initialCompetency(rows: Row[]) {
  let best = rows.findIndex((row) => row.first !== undefined || row.second !== undefined)
  let size = -1
  rows.forEach(({ delta }, i) => {
    if (delta !== undefined && Math.abs(delta) > size) {
      size = Math.abs(delta)
      best = i
    }
  })
  return Math.max(0, best)
}
