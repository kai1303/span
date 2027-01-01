import { LoadingIndicator } from '../../design-system/primitives'
import { useState } from 'react'
import { CircleHelp, Sparkles } from 'lucide-react'
import { Panel, Button, Popover, Switcher, Anchor } from '../../design-system'
import { example } from '../workspace/repository'
import { syncDate } from '../workspace/githubClient'
import type { Classifier } from './classification'
import type { InsightProps } from './Summary'
import type { useFlow } from './useFlow'
import { Cycle, Reviews, Aging, Paths } from './FlowCharts'
import { FlowInvestigation } from './FlowInvestigation'
import { flowRequest } from './flowRequest'
import './flowPanel.css'

export function FlowPanel({
  view,
  source,
  ask,
}: {
  view: InsightProps
  source: ReturnType<typeof useFlow>
  ask: Classifier
}) {
  const { enabled, stale, loading, failed, result, filtered, feed } = source
  const [tab, change] = useState('')
  const [review, show] = useState(false)
  const mode = tab || (enabled ? 'Cycle time' : 'Work')
  const Chart = mode === 'Cycle time' ? Cycle : mode === 'Reviews' ? Reviews : mode === 'Work' ? Aging : Paths
  const any =
    result.merged.length ||
    result.waiting.length ||
    result.wip.length ||
    result.done.length ||
    result.blocked.length
  return (
    <Panel className="pane ins-panel fi-panel" aria-label="Flow intelligence">
      <div className="line ins-head fi-wrap">
        <h2>Flow intelligence</h2>
        <Popover className="quiet" label="How flow works" trigger={<CircleHelp />}>
          {() => (
            <div className="ia-help">
              <h2>{mode}</h2>
              {mode === 'Cycle time' && (
                <>
                  <p>
                    Cards show medians for known intervals. The chart averages complete timelines by merge
                    date. Blank days have no qualifying merges.
                  </p>
                  <p>
                    Pickup ends at the first human review by someone other than the author. Review ends at the
                    first approval after the last change request. Times include nights and weekends.
                  </p>
                  <p>
                    For production links, set the service repository and record a merge commit or #123 on the
                    deployment. Add owner/repo#123 to a task to measure lead time.
                  </p>
                </>
              )}
              {mode === 'Reviews' && (
                <p>
                  Brighter cells mean longer waits for a first review. Merged PRs are grouped by request
                  weekday. Teams come from the service catalog.
                </p>
              )}
              {mode === 'Work' && (
                <p>
                  Each dot is an active task. Cycle time runs from the first recorded In Progress event to
                  completion. Imports have no earlier history. The Blocked label flags open work.
                </p>
              )}
              {mode === 'Paths' && (
                <p>
                  Each path represents a merged PR or pending request. Blocked comes from a linked task. A
                  missing deployment link leaves release status unknown.
                </p>
              )}
              {mode !== 'Work' && (
                <p>
                  Project and owner filters require linked tasks. GitHub samples up to 50 open and 250 merged
                  PRs per repository, with 180 days of merge history.
                </p>
              )}
            </div>
          )}
        </Popover>
        <Switcher
          className="end"
          fit
          label="Flow view"
          options={['Cycle time', 'Reviews', 'Work', 'Paths']}
          value={mode}
          onChange={change}
        />
      </div>
      {failed && (
        <div className="line">
          <small role="alert">Task history unavailable</small>
          <Button variant="quiet" onClick={source.retry}>
            Retry
          </Button>
        </div>
      )}
      {!enabled && (
        <p>
          {feed.offline ? 'GitHub unavailable. ' : ''}
          <Anchor href="#/integrations">Connect GitHub for review and deployment data</Anchor>
        </p>
      )}
      {enabled && filtered && <p>Linked PRs only</p>}
      {enabled && stale && <p role="status">GitHub sync paused or stale · Live alerts off</p>}
      {(enabled || mode === 'Work') && <Chart key={mode} view={view} data={result} />}
      <div className="line fi-wrap fi-bottom">
        <small>
          {example
            ? 'Example timelines'
            : enabled
              ? 'Synced ' + syncDate(feed.data!.synced)
              : 'Local task history'}
        </small>
        {loading && <LoadingIndicator label="Loading transitions" />}
        <Button className="end" variant="pill" disabled={!any || loading} onClick={() => show(true)}>
          <Sparkles />
          Investigate with AI
        </Button>
      </div>
      {review && (
        <FlowInvestigation
          ask={ask}
          payload={flowRequest(result, view, stale)}
          close={() => show(false)}
          draft={(body) => view.create('issue', { title: 'Review delivery flow', body })}
        />
      )}
    </Panel>
  )
}
