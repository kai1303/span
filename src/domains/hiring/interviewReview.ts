import { interviewPlan, type Candidate, type Position, type Interview } from './model.ts'
import { schedule, type Session } from './queries.ts'

// The work still waiting for the EM takes precedence over an earlier scorecard.
export function roundSession(sessions: Session[]) {
  return (
    sessions.find((s) => s.status === 'Feedback due') ??
    sessions.find((s) => s.status === 'Upcoming') ??
    sessions.filter((s) => s.status === 'Reviewed').at(-1)
  )
}
type Scorecard = NonNullable<Interview['review']>
export function completeScorecard(review: Interview['review']): review is Scorecard {
  return Boolean(review?.score && review.recommendation && review.feedback.trim())
}
export function positiveVote(vote: Scorecard['recommendation']) {
  return vote === 'Yes' || vote === 'Strong yes'
}
export function scoreText(review: Scorecard) {
  return completeScorecard(review) ? review.score + '/5 · ' + review.recommendation : 'Draft scorecard'
}
export function interviewSummary(row: Candidate, position: Position | undefined, now: Date) {
  const sessions = schedule([row], now)
  const groups = interviewPlan(position)
    .map((setting) => {
      const entries = sessions.filter((s) => s.interview.round === setting.round)
      const featured = roundSession(entries)
      const count = entries.filter((e) => !e.interview.canceled).length
      const reviews = entries.map((e) => e.interview.review).filter(completeScorecard)
      const reviewed = reviews.length
      const yes = reviews.filter((r) => positiveVote(r.recommendation)).length
      return {
        setting,
        entries,
        featured,
        count,
        reviews,
        reviewed,
        yes,
        complete: count > 0 && reviewed === count,
      }
    })
    .filter(
      ({ setting, entries }) =>
        !setting.disabled || entries.length || row.candidate.trail.some((v) => v.stage === setting.round),
    )
  const plan = groups.filter((g) => !g.setting.disabled)
  const cards = groups.reduce((sum, g) => sum + g.reviewed, 0)
  const yes = groups.reduce((sum, g) => sum + g.yes, 0)
  return {
    groups,
    total: plan.length,
    completed: plan.filter((g) => g.complete).length,
    cards,
    yes,
    no: cards - yes,
    due: sessions.filter((s) => s.status === 'Feedback due').length,
    upcoming: sessions.filter((s) => s.status === 'Upcoming').length,
  }
}

export function compareRatings(reviews: Scorecard[]) {
  const criteria = new Map<string, string>()
  const columns = reviews.map((review) => {
    const ratings = new Map<string, NonNullable<Scorecard['ratings']>[number]>()
    for (const rating of review.ratings ?? []) {
      const key = rating.criterion.trim().toLowerCase()
      if (!key || !rating.score) continue
      if (!criteria.has(key)) criteria.set(key, rating.criterion.trim())
      ratings.set(key, rating)
    }
    return ratings
  })
  const rows = Array.from(criteria, ([key, criterion]) => {
    const ratings = columns.map((column) => column.get(key))
    const scores = ratings.flatMap((r) => (r ? [r.score] : []))
    return { key, criterion, ratings, spread: Math.max(...scores) - Math.min(...scores) }
  })
  const disputed = rows
    .filter((row) => row.spread > 0 && row.ratings.some((r) => r?.note.trim()))
    .sort((a, b) => b.spread - a.spread)[0]
  return { rows, disputed: disputed?.key }
}
