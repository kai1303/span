import type { SummaryProps } from '../contracts'
import { Roadmap } from './RoadmapView'
import './delivery.css'
export { Fields } from './Fields'
export { ProjectDetail } from './ProjectDetail'
export { RiskPage } from './risks/RiskPage'
export function Summary(props: SummaryProps) {
  return props.page === 'roadmap' ? <Roadmap {...props} /> : null
}
