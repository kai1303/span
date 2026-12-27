import { ChevronRight } from 'lucide-react'
import { Panel, EmptyState, TooltipLink, Anchor, TrendChart } from '../../design-system'
import type { InsightProps } from './Summary'
import { trend, metricGroup } from './indicators'
import { duration, insightsPath } from './view'
import type { RecordItem } from '../../workspace'

export function IndicatorStrip(props: InsightProps & { metrics: RecordItem[] }) {
  const { metrics, to, days, custom } = props
  const comparison = 'Change since prior ' + duration(days)

  return (
    <Panel className="pane ins-panel ins-strip">
      <div className="line ins-head">
        <h2>Engineering metrics</h2>
        <Anchor className="quiet end" href={'#/' + insightsPath('metrics', custom ? props : days)}>
          All metrics <ChevronRight />
        </Anchor>
      </div>
      {!metrics.length && (
        <EmptyState variant="compact" className="ins-missing">
          No matching metrics
        </EmptyState>
      )}
      {metrics.slice(0, 3).map((item) => {
        const { distance, change, spark, value } = trend(item, to, days, custom)
        return (
          <div className="ins-indicator" key={item.id}>
            <TooltipLink
              hint={change ? comparison + ': ' + change : undefined}
              className="clip"
              data-record-link={item.id}
              href={'#/metrics/' + item.id}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                event.preventDefault()
                props.open(item)
              }}
            >
              <span className="clip">{item.title}</span>
              <small className="clip">
                {item.goal != null
                  ? 'Goal ' + item.goal + (item.unit ?? '')
                  : (metricGroup(item) ?? item.category ?? 'Indicator')}
              </small>
            </TooltipLink>
            <div className="ins-spark">
              {spark.length > 1 && <TrendChart label={item.title} unit={item.unit} compact data={spark} />}
            </div>
            <span className="ins-current">
              {value == null ? '—' : String(value) + (item.unit ?? '')}{' '}
              {change && <small title={comparison}>{change}</small>}
            </span>
            <small>{value == null ? 'No readings' : distance}</small>
            <ChevronRight />
          </div>
        )
      })}
    </Panel>
  )
}
