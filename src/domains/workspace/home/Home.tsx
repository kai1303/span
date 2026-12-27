import type { ReactNode } from 'react'
import type { SummaryProps } from '../../contracts'
import { Attention } from './Attention'
import { Delivery, Goals } from './Outcomes'
import { People } from './People'
import './home.css'
import './attention.css'

export function Home({ planner, ...props }: SummaryProps & { planner: ReactNode; now?: Date }) {
  return (
    <div className="em-home">
      <div className="eh-today">
        <div className="eh-planner">{planner}</div>
        <Attention {...props} />
      </div>
      <div className="eh-panels">
        <Delivery {...props} />
        <People {...props} />
        <Goals {...props} />
      </div>
    </div>
  )
}
