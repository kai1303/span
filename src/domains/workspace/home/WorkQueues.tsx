import { PullFeedStatus } from '../PullFeedStatus'
import { Anchor, Button } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { duration } from '../github'
import { followUp, pullStatus } from '../personalPulls'
import { usePersonalWork } from '../usePersonalWork'
import { Panel, dayLabel } from './Panel'

export function WorkQueues({ items, now, today, open, go, create }: SummaryProps & { now: number }) {
  const work = usePersonalWork(items, now)
  return (
    <div className="eh-panels">
      {(['mine', 'reviews'] as const).map((tab) => {
        const mine = tab === 'mine'
        const path = mine ? 'pull-requests' : 'pull-requests?view=reviews'
        return (
          <Panel
            key={tab}
            title={mine ? 'My pull requests' : 'Review inbox'}
            icon={mine ? 'pull-requests' : 'reviews'}
            count={work[tab].length}
            onOpen={() => go(path)}
            empty={
              work.issue ? (
                <PullFeedStatus issue={work.issue} />
              ) : work.partial ? (
                'Incomplete review data.'
              ) : mine ? (
                'No open PRs in this sample.'
              ) : (
                'No direct requests in this sample.'
              )
            }
          >
            {work[tab].slice(0, 4).map((pr) => (
              <Anchor
                className="eh-row"
                href={'#/' + path + (mine ? '?' : '&') + 'pr=' + encodeURIComponent(pr.key)}
                key={pr.key}
              >
                <span className="eh-main">
                  <span className="clip">{pr.title}</span>
                  <small className="clip">
                    {mine ? pullStatus(pr) : pr.author ? '@' + pr.author : 'Review requested'} · #{pr.number}
                  </small>
                </span>
                {!mine && pr.requestedAt && now >= pr.requestedAt * 1000 && (
                  <small>{duration(now / 1000 - pr.requestedAt)}</small>
                )}
              </Anchor>
            ))}
          </Panel>
        )
      })}
      <Panel
        title="Waiting on"
        icon="waiting-on"
        count={work.waitingCount}
        onOpen={() => go('waiting-on')}
        action="New follow-up"
        onAdd={() => create('issue', followUp(today))}
        empty="No follow-ups."
      >
        {work.waiting.slice(0, 4).map((row) => (
          <Button key={row.id} className="eh-row" onClick={() => open(row)}>
            <span className="eh-main">
              <span className="clip">{row.title}</span>
              <small>{row.kind === 'risk' ? 'Dependency' : 'Task'}</small>
            </span>
            {row.target && <small>{row.target < today ? 'Overdue' : dayLabel(row.target, today)}</small>}
          </Button>
        ))}
        {work.approvals.slice(0, Math.max(0, 4 - work.waiting.length)).map((pr) => (
          <Anchor key={pr.key} className="eh-row" href={'#/pull-requests?pr=' + encodeURIComponent(pr.key)}>
            <span className="eh-main">
              <span className="clip">{pr.title}</span>
              <small>Awaiting review · #{pr.number}</small>
            </span>
          </Anchor>
        ))}
      </Panel>
    </div>
  )
}
