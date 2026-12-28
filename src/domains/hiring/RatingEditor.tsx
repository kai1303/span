import { Plus } from 'lucide-react'
import { Button, Field, Input, Switcher, TextArea } from '../../design-system/primitives'
import type { Rating } from './model'

type Props = { ratings: Rating[]; change: (next: Rating[]) => void; suggestions: string[] }
export function RatingEditor({ ratings, change, suggestions }: Props) {
  function update(index: number, patch: Partial<Rating>) {
    change(ratings.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }
  function add() {
    const used = ratings.map((r) => r.criterion.trim().toLowerCase())
    const criterion = suggestions.find((s) => !used.includes(s.toLowerCase())) ?? ''
    change([...ratings, { criterion, score: 0, note: '' }])
  }
  return (
    <div className="hi-steps">
      {ratings.map((rating, i) => (
        <div className="hi-record hi-steps" key={i}>
          <div className="em-fields">
            <Field className="em-field">
              Criterion
              <Input
                required
                maxLength={80}
                value={rating.criterion}
                placeholder="e.g. Testing"
                onChange={(e) => update(i, { criterion: e.target.value })}
              />
            </Field>
            <div className="em-field">
              Rating out of 5
              <Switcher
                label={'Rating for ' + (rating.criterion || 'criterion ' + (i + 1))}
                options={[1, 2, 3, 4, 5]}
                value={rating.score || undefined}
                onChange={(score) => update(i, { score })}
              />
            </div>
            <Field className="em-field em-wide">
              Observation
              <TextArea
                rows={2}
                maxLength={4096}
                placeholder="What did the candidate do?"
                value={rating.note}
                onChange={(e) => update(i, { note: e.target.value })}
              />
            </Field>
          </div>
          <Button variant="quiet" onClick={() => change(ratings.filter((_, j) => j !== i))}>
            Remove criterion
          </Button>
        </div>
      ))}
      {ratings.length < 12 && (
        <Button variant="quiet" onClick={add}>
          <Plus />
          Add criterion
        </Button>
      )}
    </div>
  )
}
