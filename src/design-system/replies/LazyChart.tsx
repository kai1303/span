import { lazy, Suspense } from 'react'
import type { AgentChartBlock } from './chart'
const LazyChart = lazy(() => import('./AgentChart').then(({ AgentChart }) => ({ default: AgentChart })))

export function ChartLoading() {
  return <div role="status">Creating chart…</div>
}

export function AgentChart({ source }: { source: string | AgentChartBlock }) {
  return (
    <Suspense fallback={<ChartLoading />}>
      <LazyChart source={source} />
    </Suspense>
  )
}
