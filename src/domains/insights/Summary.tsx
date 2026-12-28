import type { Classifier } from './classification'
import { lazy, Suspense } from 'react'
import { Collection } from '../../collections/Collection'
import type { SummaryProps } from '../contracts'
import type { RecordItem } from '../../workspace'
import { Panel } from '../../design-system'
import { Period } from './Period'
import { Overview } from './Overview'
import { Reports } from './Reports'
import { insightView } from './view'
import './insights.css'

const Health = lazy(() => import('./Health'))
const MetricsDashboard = lazy(() => import('./ActivityChart').then((m) => ({ default: m.Activity })))

export type InsightProps = SummaryProps & ReturnType<typeof insightView> & { now: Date }
type Props = SummaryProps & {
  classify: Classifier
  personal?: boolean
  now: Date
  query?: string
  save: (item: RecordItem) => Promise<void>
}
export function Summary({ query, save, classify, ...props }: Props) {
  const { page, items } = props
  const view = { ...props, ...insightView(page, query, props.today) }
  if (page === 'metrics' || page === 'insights') {
    return (
      <div className="ins-page">
        {page === 'metrics' ? (
          <Suspense fallback={<small role="status">Loading metrics…</small>}>
            <MetricsDashboard {...view} />
          </Suspense>
        ) : (
          <>
            <Overview {...view} save={save} classify={classify} />
          </>
        )}
      </div>
    )
  }
  if (page === 'health')
    return (
      <div className="ins-page">
        <Suspense fallback={<small role="status">Loading team health…</small>}>
          <Health {...view} />
        </Suspense>
      </div>
    )
  return (
    <div className="ins-page">
      <Period {...view} />
      <Reports {...view} />
      {items.some((r) => r.kind === 'report') && (
        <Panel className="ins-library">
          <h2>{view.custom ? 'Saved reports · All dates' : 'Saved reports'}</h2>
          <Collection {...props} items={items} kind="report" save={save} />
        </Panel>
      )}
    </div>
  )
}
