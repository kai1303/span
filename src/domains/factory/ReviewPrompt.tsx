import { ArrowUpRight, CircleAlert, CircleCheck, GitBranch, GitPullRequest } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../design-system'
import { useComposerPrompt } from '../../design-system/corner/composerPrompt'
import { useFactoryScope } from './FactoryScope'
import { prTarget, sessionTrace, type Visit } from './model'
import type { ReviewChat } from './reviewChat'
import type { Decision, Section } from './RunDetail'

export function ReviewPrompt({
  visit,
  chat,
  section,
  select,
  decide,
}: {
  visit: Visit
  chat: ReviewChat
  section?: Section
  select: (section?: Section) => void
  decide: (action: Decision, trigger: HTMLButtonElement) => void
}) {
  const scope = useFactoryScope()
  const [more, showMore] = useState(false)
  const composer = useComposerPrompt()
  if (!scope) return null
  const { run } = visit
  const { earlier, ready, outdated, blocked } = chat
  const visits = sessionTrace([run]).visits
  const latest = (index: number) =>
    visits.find((v) => v.index === index && v.attempt === (run.repairs?.length ?? 0))
  const open = (next: Visit, tab?: Section) => scope.resume(run, scope.session?.mode, next.id, tab)
  const coding = latest(1)
  const testing = latest(2)
  const current = latest(3) ?? coding
  const target = prTarget(run)
  const patch = section === 'Changes'
  const reason = ((ready && patch) || chat.canRetry) && scope.blocked(run.task)
  const warning = blocked || outdated || !!(ready && run.error) || (visit.current && run.stage === 'failed')
  const Icon = warning ? CircleAlert : ready ? CircleCheck : null
  const finding = chat.report?.output || run.specKit?.review
  const failedDelivery = ready && !!run.error
  const conflict = failedDelivery && /branch already exists|name conflict/i.test(run.error)
  const inspecting = ready && !patch
  return (
    <>
      <div className="sf-coding-info" data-warning={warning || undefined} role="status" aria-atomic="true">
        <strong>
          {Icon && <Icon aria-hidden />}
          {chat.status}
        </strong>
        {chat.detail && <small>{chat.detail}</small>}
        {failedDelivery && (
          <span className="sf-delivery-recovery">
            {conflict ? (
              <>
                Patch saved. Inspect <code>span/{run.id}</code> locally. Preserve the existing branch and
                resolve the name conflict before retrying.
              </>
            ) : (
              'Patch saved. Check run history and resolve the error before retrying.'
            )}
          </span>
        )}
        {inspecting && !failedDelivery && (
          <small className="sf-next-step">Review the patch before approval.</small>
        )}
        {(blocked || (patch && ready && !failedDelivery)) && finding && (
          <span className="sf-review-finding">{finding.replace(/[*#`]/g, '').trim().split('\n')[0]}</span>
        )}
        {ready && patch && (
          <small className="sf-next-step">
            {target
              ? 'PR to ' + target.github + ' · ' + target.baseBranch
              : !run.github
                ? 'Local only · No GitHub origin'
                : !run.featureHead
                  ? 'Local only · Saved before PR support'
                  : 'Local only · No base branch'}
          </small>
        )}
        {reason && <small>{reason}</small>}
      </div>
      <div className="line sf-coding-actions" data-more={more || undefined}>
        <Button variant="quiet" className="sf-more" aria-expanded={more} onClick={() => showMore(!more)}>
          {more ? 'Less' : 'More'}
        </Button>
        {earlier && current ? (
          <>
            {run.patch && (
              <Button variant="quiet" onClick={() => open(current, 'Changes')}>
                View latest patch
              </Button>
            )}
            <Button variant="pill" onClick={() => open(current)}>
              {current.index === 3 ? 'Open latest review' : 'Open Coding'} <ArrowUpRight />
            </Button>
          </>
        ) : (
          <>
            {chat.canRetry && (
              <Button
                variant="primary"
                disabled={scope.busy || !!reason || composer.pending}
                onClick={() =>
                  void scope.request('/runs/' + run.id + '/review-retries', {
                    tree: run.tree,
                    attempt: visit.attempt,
                  })
                }
              >
                Retry Review
              </Button>
            )}
            {run.specKit?.review && run.specKit.approved && (
              <Button
                variant="quiet"
                className="sf-secondary"
                aria-expanded={section === 'Coverage'}
                onClick={() => select(section === 'Coverage' ? undefined : 'Coverage')}
              >
                Coverage
              </Button>
            )}
            {coding && chat.canChange && (
              <Button
                className={blocked ? undefined : 'sf-secondary'}
                variant={blocked ? 'primary' : 'quiet'}
                onClick={() => {
                  open(coding)
                  requestAnimationFrame(() => composer.focus?.())
                }}
              >
                {blocked ? 'Answer in Coding' : 'Request changes in Coding'} <ArrowUpRight />
              </Button>
            )}
            {!patch && run.patch && (
              <Button
                className={ready ? undefined : 'sf-secondary'}
                variant={ready ? 'primary' : 'quiet'}
                onClick={() => select('Changes')}
              >
                {failedDelivery ? 'Review patch to retry' : 'Review patch'}
              </Button>
            )}
            {outdated && testing && (
              <Button variant="pill" onClick={() => open(testing)}>
                Open Testing <ArrowUpRight />
              </Button>
            )}
            {!visit.current && (
              <Button variant="pill" onClick={() => scope.resume(run, scope.session?.mode)}>
                Jump to latest
              </Button>
            )}
            {patch && ready && (
              <Button
                variant="primary"
                disabled={scope.busy || !!reason || composer.pending}
                onClick={(e) => decide('approval', e.currentTarget)}
              >
                {target ? <GitPullRequest /> : <GitBranch />}
                {target
                  ? 'Approve & create PR'
                  : failedDelivery
                    ? 'Retry local delivery…'
                    : 'Approve locally'}
              </Button>
            )}
          </>
        )}
      </div>
    </>
  )
}
