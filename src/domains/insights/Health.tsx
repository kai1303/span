import { useMemo, useState } from 'react'
import { Button } from '../../design-system'
import { example } from '../workspace/repository'
import { sampleHealth } from '../workspace/sampleHealth'
import { Period } from './Period'
import { Pulse } from './Pulse'
import { coverage } from './team'
import { shortDay } from './activitySeries'
import { Toolbar } from './health/Toolbar'
import { Activity } from './health/Activity'
import { Charts } from './health/Charts'
import { Coverage } from './health/Coverage'
import { Workload } from './health/Workload'
import { Details, History, type Detail } from './health/History'
import { defaults, healthData, type Inspect } from './health/model'
import type { InsightProps } from './Summary'
import './health/dashboard.css'

export default function Health(view: InsightProps) {
  const { items, now, today, from, to, days, custom } = view
  const [filters, update] = useState(defaults)
  const [detail, setDetail] = useState<Detail>()
  const [preview, setPreview] = useState(
    () => example && new URLSearchParams(location.search).has('healthPreview'),
  )
  const samples = useMemo(() => (preview ? sampleHealth(items, today) : []), [preview, items, today])
  const data = useMemo(
    () => healthData([...items, ...samples], { from, to, days, custom }, filters),
    [items, samples, from, to, days, custom, filters],
  )
  const current = useMemo(
    () => (to === today ? coverage(items, today, now) : undefined),
    [items, today, now, to],
  )
  const open = (r: InsightProps['items'][number]) => {
    if (items.some((i) => i.id === r.id)) view.open(r)
    else setDetail({ title: 'Sample check-in', rows: [r] })
  }
  const scope = from + to + JSON.stringify(filters) + preview
  const inspect: Inspect = (title, rows) => setDetail({ title, rows })
  return (
    <>
      <Period {...view}>
        {example && (
          <Button
            variant="quiet"
            aria-pressed={preview}
            onClick={() => {
              setPreview(!preview)
              update(defaults)
            }}
          >
            {preview ? 'Hide sample activity' : 'Show sample activity'}
          </Button>
        )}
      </Period>
      <Toolbar {...{ filters, update, data }} />
      <Pulse {...{ view, data, current, inspect }} project={filters.project} />
      {data.events.length ? (
        <Activity
          key={'activity-' + scope}
          records={items}
          open={view.open}
          range={view}
          {...{ data, inspect }}
        />
      ) : (
        <small role="status">No activity matches this period and filters.</small>
      )}
      <Charts {...{ data, inspect }} />
      {current && (
        <>
          <div className="line ins-head">
            <h2>Team today</h2>
            <small>
              {shortDay(today)} · All projects{preview ? ' · Excludes sample activity' : ''}
            </small>
          </div>
          <div className="ins-pair ins-wide th-live">
            <Workload {...{ current, view, inspect }} />
            <Coverage {...{ current, view }} />
          </div>
        </>
      )}
      <History key={'history-' + scope} rows={data.history} projects={data.projects} open={open} />
      {detail && <Details detail={detail} samples={samples} close={() => setDetail(undefined)} open={open} />}
    </>
  )
}
