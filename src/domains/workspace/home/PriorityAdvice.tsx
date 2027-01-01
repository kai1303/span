import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { useContext, type ReactNode } from 'react'
import { Button } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { followUp } from '../../insights/moveRules'
import { MoveActions } from '../../insights/MoveActions'
import { MoveSession, moveKey } from '../../insights/moveSession'
import type { Advice } from './priorityMoves'
import type { Signal } from './briefingSignals'

type Props = Pick<SummaryProps, 'create'> & {
  advice: Advice[]
  selected?: Signal
  steps?: string
  children?: (controls: ReactNode) => ReactNode
}

export function PriorityAdvice({ advice, create, selected, steps, children }: Props) {
  const session = useContext(MoveSession)!
  const first = advice[0].move
  // When a recovery option targets a linked record, use that same record in both drafts.
  const move =
    selected && steps
      ? {
          id: first.id,
          title: 'Follow up on ' + selected.title,
          reason: selected.recovery?.label ?? advice.map(({ move }) => move.reason).join(' · '),
          action: steps,
          rows: selected.recovery ? selected.records : advice.flatMap(({ move }) => move.rows),
        }
      : first
  const keys = [moveKey(first), ...advice.map(({ source }) => moveKey(source))]
  if (keys.some((key) => session.dismissed.includes(key)))
    return (
      <Button variant="quiet" onClick={() => session.restore(keys)}>
        Restore recommendation
      </Button>
    )
  // Dismiss the priority's suggestion even when an alternative draft is selected.
  const controls = <MoveActions move={first} draft={followUp(move)} create={create} />
  return (
    <div className="mg-advice">
      {children ? (
        children(controls)
      ) : (
        <div className="recommendation">
          <div>
            <span className="line">
              <TwoToneIcon {...workspaceGlyphs.briefing} size="auto" /> Suggested action
            </span>
            <small>{move.reason}</small>
            <p>{move.action}</p>
          </div>
          {controls}
        </div>
      )}
    </div>
  )
}
