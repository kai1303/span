import { Pill } from '../../design-system/primitives'
import { positiveVote } from './interviewReview'
import type { Interview } from './model'

type Vote = NonNullable<Interview['review']>['recommendation']

export function Recommendation({ vote, count }: { vote: Vote; count?: number }) {
  if (!vote || count === 0) return null
  return (
    <span className="hi-vote">
      <Pill tone={positiveVote(vote) ? 'positive' : 'negative'}>
        {count !== undefined && count + ' '}
        {vote}
      </Pill>
    </span>
  )
}
