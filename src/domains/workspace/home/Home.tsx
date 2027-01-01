import { type AskGraph } from '../graphQuestion'
import type { ReactNode } from 'react'
import type { SummaryProps } from '../../contracts'
import { example } from '../repository'
import { LatestBlogs } from './LatestBlogs'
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
  askGraph?: AskGraph
  now?: Date
}) {
  return (
    <div className="em-home mg-home">
      <DailyBriefing {...props} management />
      <div className="eh-today">
        <div className="eh-planner">{planner}</div>
      </div>
      <div className="eh-panels">
        <Delivery {...props} />
        <People {...props} />
        <Goals {...props} />
      </div>
      {!example && <LatestBlogs today={props.today} />}
    </div>
  )
}
