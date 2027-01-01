import { useState } from 'react'
import { ArrowUpRight, Copy } from 'lucide-react'
import { Anchor, Button, Disclosure } from '../../design-system'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { useRepositoryGraph } from '../workspace/useRepositoryGraph'
import { useWorkspacePulls } from '../workspace/developmentSource'
import { deliveryStatus } from './progressModel'
import { stageReport } from './compact'
import { deliveryEvidence } from './compactDelivery'
import { useFactoryScope } from './FactoryScope'
import type { Visit } from './model'

export function DeliveryDetails({ visit }: { visit: Visit }) {
  const { run } = visit
  const origin = useFactoryScope()?.board?.origins?.[run.path]
  const repositories = useRepositoryGraph(true)
  const { data, offline } = useWorkspacePulls()
  const [notice, report] = useState('')
  const selection = data?.selection
  const selected = new Set(selection?.repos.map((repo) => repo.toLowerCase()))
  const pulls =
    data && !offline && !data.paused && !data.error && selection?.flow && selection.insights
      ? data.samples.flatMap((sample) =>
          selected.has(sample.repo.toLowerCase())
            ? (sample.flow ?? []).map((pull) => ({ ...pull, repo: sample.repo }))
            : [],
        )
      : []
  const { commit, pull } = deliveryEvidence(visit, repositories, pulls, origin) ?? {}
  const published =
    run.github && run.pullRequest
      ? 'https://github.com/' + run.github + '/pull/' + run.pullRequest
      : undefined
  const description = stageReport(visit) || run.summary
  const details = [
    run.title,
    published,
    description,
    run.branch && 'Branch: ' + run.branch,
    commit && 'Commit: ' + commit,
  ]
    .filter(Boolean)
    .join('\n\n')
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      report('Copied ' + label)
    } catch {
      report('Could not copy. Select the details to copy them manually.')
    }
  }
  return (
    <div className="sf sf-delivered">
      {published ? (
        <strong>
          Pull request created ·{' '}
          <Anchor className="sf-source-link" href={published} target="_blank" rel="noopener noreferrer">
            {run.github}#{run.pullRequest}
            <ArrowUpRight size={14} aria-hidden />
          </Anchor>
        </strong>
      ) : (
        <strong>{run.featureHead ? 'Local branch ready' : 'Local branch created'} · Approved locally</strong>
      )}
      <div className="line sf-branch-copy">
        <code>{run.branch || 'Branch unavailable'}</code>
        {run.branch && (
          <Button variant="quiet" onClick={() => copy(run.branch, 'branch name')}>
            <Copy /> Copy branch
          </Button>
        )}
      </div>
      {published ? (
        <small>Base · {run.baseBranch}</small>
      ) : pull ? (
        <div>
          <strong>
            {pull.repo}#{pull.number}
            {pull.merged != null ? ' · Merged' : pull.draft ? ' · Draft' : ''}
          </strong>
          <p>{pull.title}</p>
        </div>
      ) : (
        <small>No published PR confirmed</small>
      )}
      <Disclosure
        label={(published ? 'PR details' : 'PR draft') + (commit ? ' · ' + commit.slice(0, 9) : '')}
      >
        <strong>{run.title}</strong>
        {description && <AgentMarkdown text={description} />}
        <p>
          Commit · <code>{commit || 'Unavailable'}</code>
        </p>
        <Button variant="quiet" onClick={() => copy(details, 'PR details')}>
          <Copy /> Copy PR details
        </Button>
      </Disclosure>
      <small role="status">{notice}</small>
    </div>
  )
}

export function DeliveryRecovery({ visit }: { visit: Visit }) {
  const scope = useFactoryScope()
  const { run } = visit
  return (
    <>
      <div className="sf-coding-info" role="alert">
        <strong>{deliveryStatus(run)}</strong>
        {run.error && <small>{run.error}</small>}
      </div>
      <div className="line sf-coding-actions">
        <Button variant="pill" onClick={() => scope?.resume(run, scope.session?.mode)}>
          Return to Review
        </Button>
      </div>
    </>
  )
}
