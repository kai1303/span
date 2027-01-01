import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, Panel, useControlMotion } from '../../design-system'
import { syncDate } from './githubClient'
import { useWorkspacePulls } from './developmentSource'
import { summarize } from './github'
import './github.css'

export function GitHubResults({ destination }: { destination: 'delivery' | 'insights' }) {
  const feed = useWorkspacePulls()
  return <GitHubSummary destination={destination} {...feed} />
}
export function GitHubSummary({
  destination,
  data,
  offline,
}: { destination: 'delivery' | 'insights' } & ReturnType<typeof useWorkspacePulls>) {
  const [limit, show] = useState(5)
  const { reveal } = useControlMotion()
  if (
    !data?.selection?.[destination] ||
    !(data.selection.requests || data.selection.firstReview || data.selection.mergeTime)
  )
    return null
  const { selection, samples } = data
  const { waiting, open, first, reviewed, merge, merged } = summarize(samples)
  return (
    <Panel className="gh-results">
      <motion.div {...reveal}>
        <div className="line gh-heading">
          <TwoToneIcon {...workspaceGlyphs['pull-requests']} size={16} />
          <h2>GitHub pull requests</h2>
          <Anchor className="end" href="#/integrations">
            Integrations
          </Anchor>
        </div>
        <small>
          {data.paused ? 'Paused · ' : ''}Last synced {syncDate(data.synced)} · {samples.length}{' '}
          {samples.length === 1 ? 'repository' : 'repositories'}
        </small>
        {(offline || data.error) && (
          <p role="alert">
            Showing the last successful sync. {offline ? 'Span API unavailable.' : data.error}
          </p>
        )}
        <div className="gh-stats">
          {selection.requests && (
            <div>
              Awaiting review<strong>{waiting.length}</strong>
              <small>of {open} open PRs</small>
            </div>
          )}
          {selection.firstReview && (
            <div>
              Median first review<strong>{first}</strong>
              <small>{reviewed} reviewed PRs</small>
            </div>
          )}
          {selection.mergeTime && (
            <div>
              Median merge time<strong>{merge}</strong>
              <small>{merged} merged PRs</small>
            </div>
          )}
        </div>
        {waiting.slice(0, limit).map((pr) => (
          <Anchor
            target="_blank"
            rel="noreferrer"
            className="line gh-pull"
            key={pr.repo + '#' + pr.number}
            href={'https://github.com/' + pr.repo + '/pull/' + pr.number}
          >
            <span className="clip">
              {pr.title}
              <small>
                {pr.repo} #{pr.number} · Opened {syncDate(pr.created)}
              </small>
            </span>
            <ArrowUpRight className="end" />
          </Anchor>
        ))}
        {waiting.length > 5 && (
          <Button variant="quiet" onClick={() => show(limit >= waiting.length ? 5 : limit + 10)}>
            {limit >= waiting.length ? 'Show fewer' : 'Show more (' + (waiting.length - limit) + ')'}
          </Button>
        )}
        <small className="gh-scope">
          Based on the 50 most recently updated {selection.requests && 'open '}
          {selection.requests &&
            (selection.firstReview || selection.mergeTime) &&
            'and 50 most recently updated '}
          {(selection.firstReview || selection.mergeTime) && 'merged '}pull requests per repository, or fewer
          if unavailable.
        </small>
      </motion.div>
    </Panel>
  )
}
