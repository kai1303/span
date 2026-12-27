import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '../../../../design-system/primitives'
import { RadarPair } from '../../../../design-system/RadarPair'
import type { RadarFocus } from '../../../../design-system/useRadarFocus'
import { period, type Review } from './assessment'
import type { Perspective } from './comparison'
import { ratingSummary, initialCompetency } from './ratingSummary'
import { skills, levels } from './rubric'

type Props = {
  person: string
  review: Review
  earlier?: Review
  perspective: Perspective
  focus: RadarFocus
}

function change(delta?: number) {
  if (delta === undefined) return '—'
  if (delta === 0) return '0'
  return delta > 0 ? '+' + delta : String(delta)
}

export function SkillRatings({ person, review, earlier, perspective, focus }: Props) {
  const { rows } = ratingSummary(review, earlier, perspective)
  const first = earlier ? period(earlier.quarter) : 'Self'
  const second = earlier ? period(review.quarter) : 'Manager'
  const description = earlier ? perspective + ' ratings · ' + first + ' to ' + second : period(review.quarter)
  const target = levels[review.target - 1]
  return (
    <RadarPair
      label={'Skills for ' + person + ' · ' + description}
      focus={focus}
      initialAxis={initialCompetency(rows)}
      axes={skills.map((s) => s.axis)}
      axisName={(index) => skills[index].name}
      max={levels.length}
      series={[
        { label: first, values: rows.map((row) => row.first) },
        { label: second, values: rows.map((row) => row.second) },
      ]}
      detail={(i) =>
        earlier ? (
          <span>
            Change <b>{change(rows[i].delta)}</b>
          </span>
        ) : (
          <span>
            {target} target <b>{review.target}</b>
          </span>
        )
      }
      action={(i) => {
        const open = focus.pinned === i
        return (
          <Button variant="quiet" aria-expanded={open} onClick={focus.pointer(i).onClick}>
            {open ? 'Hide evidence' : 'View evidence'} {open ? <ChevronDown /> : <ChevronRight />}
          </Button>
        )
      }}
    />
  )
}
