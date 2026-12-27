import { useMemo, useState } from 'react'
import { Button, EmptyState } from '../../design-system'
import { example } from '../workspace/repository'
import { sampleMetrics } from '../workspace/sampleMetrics'
import { Period } from './Period'
import { insightsPath } from './view'
import { defaultFilters, metricIndex, filterMetrics, type Reading } from './metrics/model'
import { chartGroups } from './metrics/summary'
import { Highlights } from './metrics/Highlights'
import { Targets } from './metrics/Targets'
import { Toolbar } from './metrics/Toolbar'
import { SingleMetric } from './metrics/SingleMetric'
import { PerformanceChart } from './metrics/PerformanceChart'
import { MetricLibrary } from './metrics/MetricLibrary'
import { MetricHistory } from './metrics/MetricHistory'
import type { InsightProps } from './Summary'
import './metrics/dashboard.css'

export function Activity(view: InsightProps) {
  const { items, from, to, days, custom, indicator, go } = view
  const [filters, setFilters] = useState(defaultFilters)
  const [preview, setPreview] = useState(
    () => example && new URLSearchParams(location.search).has('metricsPreview'),
  )
  const samples = useMemo(
    () => (preview ? sampleMetrics(items, view.today) : []),
    [preview, items, view.today],
  )
  const index = useMemo(
    () => metricIndex([...items, ...samples], { from, to, days, custom }),
    [items, samples, from, to, days, custom],
  )
  const rows = filterMetrics(index.rows, filters)
  const selected = rows.find((r) => r.item.id === indicator)
  const showHistory = (row?: Reading) => go(insightsPath('metrics', custom ? view : days, row?.item.id))
  const inspect = (row: Reading) => {
    if (samples.includes(row.item)) return showHistory(row)
    view.open(row.item)
  }
  const groups = chartGroups(rows)
  const single = rows.length === 1
  const empty = !index.rows.length
  return (
    <>
      <Period {...view}>
        {example && (
          <Button
            variant="quiet"
            aria-pressed={preview}
            onClick={() => {
              setPreview(!preview)
              setFilters(defaultFilters)
            }}
          >
            {preview ? 'Hide sample metrics' : 'Show sample metrics'}
          </Button>
        )}
      </Period>
      <Toolbar
        projects={index.projects}
        view={view}
        count={rows.length}
        total={index.rows.length}
        filters={filters}
        update={setFilters}
      />
      {!rows.length ? (
        <EmptyState className="ins-panel">
          <h2>{empty ? 'No metrics yet' : 'No matching metrics'}</h2>
          {empty ? (
            <Button variant="pill" onClick={() => view.create('metric')}>
              Add a metric
            </Button>
          ) : (
            <Button variant="pill" onClick={() => setFilters(defaultFilters)}>
              Clear filters
            </Button>
          )}
        </EmptyState>
      ) : (
        <>
          {!single && <Highlights rows={rows} inspect={inspect} />}
          <div className="im-panels">
            {single ? (
              <SingleMetric row={rows[0]} inspect={showHistory} />
            ) : (
              groups.map((g) => <PerformanceChart {...g} inspect={inspect} key={g.label} />)
            )}
            <Targets
              rows={rows}
              project={filters.project}
              status={filters.status}
              filter={(key, value) => setFilters({ ...filters, [key]: value })}
            />
          </div>
          <MetricLibrary
            history={showHistory}
            samples={samples}
            rows={rows}
            total={index.rows.length}
            inspect={inspect}
            days={days}
          />
        </>
      )}
      {selected && (
        <MetricHistory
          sample={samples.includes(selected.item)}
          row={selected}
          view={view}
          close={() => showHistory()}
        />
      )}
    </>
  )
}
