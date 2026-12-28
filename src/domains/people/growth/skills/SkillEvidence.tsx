import { ChevronRight, X } from 'lucide-react'
import { Button, Collapse, Tooltip } from '../../../../design-system/primitives'
import type { RadarFocus } from '../../../../design-system/useRadarFocus'
import type { ViewProps } from '../types'
import { period, type Review } from './assessment'
import { skills, levels } from './rubric'

type Props = Pick<ViewProps, 'items' | 'open'> & {
  review: Review
  earlier?: Review
  focus: RadarFocus
  onEdit: (start: number) => void
}

export function SkillEvidence({ items, open, review, earlier, focus, onEdit }: Props) {
  const { pinned } = focus
  const skill = pinned === undefined ? undefined : skills[pinned]
  return (
    <Collapse open={!!skill} resize duration={0.2}>
      {skill && (
        <div className="skill-detail">
          <div className="line">
            <strong>{skill.name}</strong>
            {!earlier && (
              <Button className="end" variant="quiet" onClick={() => onEdit(pinned!)}>
                Edit competency
              </Button>
            )}
            <Tooltip
              className={earlier ? 'end' : undefined}
              variant="quiet"
              hint="Clear selection"
              aria-label="Clear selection"
              onClick={focus.clear}
            >
              <X />
            </Tooltip>
          </div>
          <div className="skill-evidence">
            {(earlier ? [earlier, review] : [review]).map((entry) => {
              const rating = entry.ratings[skill.id]
              const source = rating?.record && items.find((r) => r.id === rating.record)
              return (
                <div key={entry.quarter}>
                  {earlier && <strong>{period(entry.quarter)} · </strong>}
                  <small>
                    {levels[entry.target - 1]} target · {skill.expectations[entry.target - 1]}
                  </small>
                  {rating?.selfNote && (
                    <p>
                      <strong>Self · </strong>
                      {rating.selfNote}
                    </p>
                  )}
                  {rating?.note ? (
                    <p>
                      {entry.submission && <strong>Manager · </strong>}
                      {rating.note}
                    </p>
                  ) : (
                    !rating?.selfNote && <p>No assessment yet.</p>
                  )}
                  {source && (
                    <Button variant="quiet" onClick={() => open(source)}>
                      {source.title} <ChevronRight />
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Collapse>
  )
}
