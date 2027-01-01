import { PullFeedStatus } from './PullFeedStatus'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, Plus } from 'lucide-react'
import {
  Anchor,
  Button,
  EmptyState,
  Panel,
  Pill,
  SearchField,
  ViewTabs,
  useControlMotion,
} from '../../design-system'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'
import { syncDate } from './githubClient'
import { example } from './repository'
import { PullRow } from './PullRow'
import { followUp, pullStatus, type QueueTab } from './personalPulls'
import { usePersonalWork } from './usePersonalWork'
import './pull-requests.css'

export type PullView = SummaryProps & { now: number; save: (item: RecordItem) => Promise<void> }
type Work = ReturnType<typeof usePersonalWork>

function Source({ work }: { work: Work }) {
  return (
    <div className="line pq-source" role="status">
      <small>
        {work.issue ? (
          <PullFeedStatus issue={work.issue} />
        ) : example ? (
          'Example data'
        ) : (
          'Synced ' + syncDate(work.synced!)
        )}
      </small>
      {!example && (
        <Anchor className="quiet" href="#/integrations">
          GitHub settings <ArrowUpRight />
        </Anchor>
      )}
      {work.partial && <small>Some review requests could not be checked.</small>}
    </div>
  )
}

export function PullRequests({ tab, filter, ...view }: PullView & { tab: QueueTab; filter?: string }) {
  const work = usePersonalWork(view.items, view.now)
  const [query, search] = useState(filter ?? '')
  const { update } = useControlMotion()
  const rows = work[tab].filter((pr) => {
    if (filter && query === filter) return pr.key === filter
    return [pr.title, pr.key, pr.author, pullStatus(pr)]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  })
  return (
    <div className="pq">
      <div className="line pq-tools">
        <ViewTabs
          label="Pull request views"
          value={tab}
          onChange={(t: QueueTab) => {
            search('')
            view.go(t === 'mine' ? 'pull-requests' : 'pull-requests?view=reviews')
          }}
          tabs={[
            { key: 'mine', label: 'My pull requests', count: work.mine.length },
            { key: 'reviews', label: 'Review inbox', count: work.reviews.length },
          ]}
        />
        <SearchField label="Filter pull requests" value={query} onChange={(e) => search(e.target.value)} />
      </div>
      <Source work={work} />
      {!work.issue && (
        <motion.div key={tab} {...update}>
          {rows.length ? (
            <Panel className="pane">
              {rows.map((pr) => (
                <PullRow key={pr.key} pr={pr} work={work} view={view} />
              ))}
            </Panel>
          ) : (
            <EmptyState>
              {query
                ? 'No matching pull requests.'
                : tab === 'mine'
                  ? 'No open pull requests by you in this sample.'
                  : 'No direct review requests in this sample.'}
            </EmptyState>
          )}
          <small className="pq-note">
            Up to 50 recent open PRs per selected repository. Direct requests exclude drafts and team
            requests. Link a task to add the PR reference to its labels. Flow intelligence makes those links
            available in Knowledge.
          </small>
        </motion.div>
      )}
    </div>
  )
}

export function WaitingOn(view: PullView) {
  const work = usePersonalWork(view.items, view.now)
  const names = new Map(view.items.map((r) => [r.id, r.title]))
  return (
    <div className="pq">
      <div className="line pq-tools">
        <h2>Follow-ups and dependencies</h2>
        <Button variant="pill" onClick={() => view.create('issue', followUp(view.today))}>
          <Plus /> New follow-up
        </Button>
      </div>
      <small className="pq-note">
        Add the Waiting on or Blocked label to a task. Its due date sets the Inbox reminder. Complete the task
        or remove the label to clear it here.
      </small>
      {work.waiting.length ? (
        <Panel className="pane">
          {work.waiting.map((row) => (
            <Button className="pq-row pq-wait" key={row.id} onClick={() => view.open(row)}>
              <span className="pq-main">
                <strong>{row.title}</strong>
                <small>
                  {[
                    row.kind === 'risk'
                      ? 'Dependency'
                      : row.labels?.some((l) => l.trim().toLowerCase() === 'blocked')
                        ? 'Blocked'
                        : 'Follow-up',
                    names.get(row.projectId),
                    names.get(row.owner ?? ''),
                    names.get(row.sourceId ?? ''),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <Pill
                tone={
                  row.target && row.target < view.today
                    ? 'negative'
                    : row.target === view.today
                      ? 'warning'
                      : 'neutral'
                }
              >
                {!row.target
                  ? 'No date'
                  : row.target === view.today
                    ? 'Today'
                    : (row.target < view.today ? 'Overdue · ' : '') + row.target}
              </Pill>
            </Button>
          ))}
        </Panel>
      ) : (
        <EmptyState>No open follow-ups or dependencies.</EmptyState>
      )}
      <h2>Awaiting review on my PRs</h2>
      <Source work={work} />
      {!work.issue &&
        (work.approvals.length ? (
          <Panel className="pane">
            {work.approvals.map((pr) => (
              <PullRow key={pr.key} pr={pr} work={work} view={view} />
            ))}
          </Panel>
        ) : (
          <EmptyState>No additional PRs awaiting review.</EmptyState>
        ))}
    </div>
  )
}
