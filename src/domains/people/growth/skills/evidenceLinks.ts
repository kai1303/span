import type { RecordItem } from '../../../../workspace.ts'
import type { Review } from './assessment.ts'

function detach(review: Review, id: string): Review {
  const matches = Object.entries(review.ratings).filter(([, rating]) => rating.record === id)
  if (!matches.length) return review
  const ratings = { ...review.ratings }
  for (const [skill, { record, ...rating }] of matches) Object.assign(ratings, { [skill]: rating })
  return { ...review, ratings }
}

export function detachEvidence(person: RecordItem, id: string) {
  const history = person.skillReviews
  if (!history) return person
  const skillReviews = history.map((review) => detach(review, id))
  return skillReviews.some((review, i) => review !== history[i]) ? { ...person, skillReviews } : person
}
