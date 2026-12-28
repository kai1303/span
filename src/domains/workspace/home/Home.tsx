import { HomeMoves } from '../../insights/NextMoves'
import type { ReactNode } from 'react'
import type { SummaryProps } from '../../contracts'
import { Attention } from './Attention'
import type { BriefingModel } from './useBriefing'
import { DailyBriefing } from './DailyBriefing'
import { Delivery, Goals } from './Outcomes'
import { People } from './People'
import './home.css'
import './attention.css'

export function Home({
  planner,
  ...props
}: SummaryProps & {
  planner: ReactNode
  briefing: BriefingModel
  askGraph?: (prompt: string) => void
  now?: Date
}) {
  return (
    <div className="em-home mg-home">
      <DailyBriefing {...props} management />
      <div className="eh-today">
        <div className="eh-planner">{planner}</div>
        <Attention {...props} />
      </div>
      <HomeMoves {...props} />
      <div className="eh-panels">
        <Delivery {...props} />
        <People {...props} />
        <Goals {...props} />
      </div>
    </div>
  )
}
