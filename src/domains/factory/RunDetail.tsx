import { ProgressTrack } from './RunDecision'
import { TestPlanHistory } from './TaskReplies'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ChevronRight, FileDiff, X, GitBranch, Square, Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Collapse, Disclosure, Pill, Switcher, Notice, useControlMotion } from '../../design-system'
import { ChangeStats } from '../../design-system/replies/FileChanges'
import { checkoutLabel } from './intake'
import type { DraftFile } from './draftChanges'
import { reviewOutdated } from './checkSummary'
import { Verification } from './TestResults'
import { KnowledgePanel } from './KnowledgePanel'
import { SpecPanel } from './SpecPanel'
import { UsageSummary } from './UsageSummary'
import {
  sessionTrace,
  discussingVisit,
  visitTurns,
  checks,
  changedLines,
  recoveryVisit,
  reviewFeedback,
  runStatus,
  streaming,
  repairLabel,
  type Visit,
  type Run,
} from './model'
import { useFactoryScope } from './FactoryScope'
import { example } from '../workspace/repository'

export type Decision = 'approval' | 'discard' | 'cancellation'
export function RunBadge({ run }: { run: Run }) {
  const { stage } = run
  return (
    <Pill
      tone={
        !streaming(run) && (stage === 'review' || reviewFeedback(run))
          ? 'warning'
          : stage === 'failed'
            ? 'negative'
            : stage === 'approved'
              ? 'positive'
              : 'neutral'
      }
    >
      {runStatus(run)}
    </Pill>
  )
}

export function ReviewRecovery({ visit, details = false }: { visit: Visit; details?: boolean }) {
  const scope = useFactoryScope()
  const { run } = visit
  const coding = recoveryVisit(run)
  if (!scope || !coding || example) return null
  const inCoding = visit.id === coding.id
  if (!details && !visit.current && !inCoding) return null
  const attempted = run.turns?.slice((run.reviewBlock ?? 0) + 1).some((t) => !t.discussion)
  return (
    <div className="sf-evidence">
      <strong role="status">Awaiting input</strong>
      {(details || inCoding) && <Notice>Review: {reviewFeedback(run)}</Notice>}
      {attempted && run.error && <Notice role="alert">{run.error}</Notice>}
      {inCoding ? (
        <small>Ask a question or request a correction. Changes must pass checks, Testing and Review.</small>
      ) : (
        <div className="line sf-wrap">
          <Button variant="primary" onClick={() => scope.resume(run, scope.session?.mode, coding.id)}>
            Return to Coding
          </Button>
        </div>
      )}
    </div>
  )
}

export type Section = 'Patch summary' | 'Spec' | 'Coverage' | 'Changes' | 'Activity' | 'Checks' | 'Knowledge'
export function visitSection(visit: Visit): Section {
  if (visit.index === 0 && visit.run.specKit?.revisions.length) return 'Spec'
  if (visit.index === 2) return 'Checks'
  return visit.run.patch ? 'Changes' : 'Activity'
}

type DetailProps = {
  visit: Visit
  file?: DraftFile
  decide: (action: Decision, trigger?: HTMLButtonElement) => void
  disabled: boolean
  select: (section?: Section) => void
  stagePrompt?: boolean
  confirmation?: ReactNode
}

export function RunDetail({ tab, ...props }: DetailProps & { tab?: Section }) {
  // Opening the review patch moves this panel into the report, above its copy action.
  return (
    <Collapse open={!!tab} animateOnMount>
      {tab && <DetailContent {...props} tab={tab} />}
    </Collapse>
  )
}

function DetailContent({
  visit,
  file,
  decide,
  disabled,
  tab,
  select,
  confirmation,
  stagePrompt,
}: DetailProps & { tab: Section }) {
  const { run } = visit
  const inReview = (visit.index === 3 && tab !== 'Spec') || (!example && visit.index === 4)
  const earlierReview = inReview && visit.attempt !== (run.repairs?.length ?? 0)
  const live = streaming(run)
  const selectedAttempt = visit.index ? visit.attempt : undefined
  const { reduced, update, transition } = useControlMotion()
  const patchId = useId()
  const expanded = tab === 'Changes'
  const reviewPatch = inReview && !earlierReview && !!run.patch && (expanded || tab === 'Patch summary')
  const hasSpec = !!run.specKit?.revisions.length
  const stats = changedLines(run.patch)
  const details = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (tab === 'Patch summary') return
    // Let the chat finish resizing and following its last message before revealing the controls.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        details.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' }),
      )
    })
    return () => cancelAnimationFrame(frame)
  }, [tab, reduced])
  const checkout = (
    <bdi>
      {checkoutLabel(run.path)} {run.base && '· ' + run.base.slice(0, 9)}
    </bdi>
  )
  const content = (
    <>
      {!reviewPatch && (
        <div className="line sf-detail-heading">
          <small className={inReview ? 'sf-checkout' : undefined}>{checkout}</small>
          <Button variant="quiet" aria-label="Close details" onClick={() => select()}>
            <X />
          </Button>
        </div>
      )}
      {!inReview && selectedAttempt !== undefined && run.repairs?.[selectedAttempt] && (
        <small>This attempt led to repair {selectedAttempt + 1}. The patch shows the latest attempt.</small>
      )}
      {inReview ? null : reviewFeedback(run) ? (
        <ReviewRecovery visit={visit} details />
      ) : (
        run.error &&
        !(stagePrompt && (visit.current || visit.index === 2)) && <Notice role="alert">{run.error}</Notice>
      )}
      {!inReview && run.stage === 'review' && tab === 'Changes' && (
        <small>
          {checks[run.check]} {reviewOutdated(run) ? 'out of date' : 'passed'}
          {run.specKit?.review ? ' · Coverage review in Spec' : ''}
        </small>
      )}
      {run.branch && visit.index !== 4 ? (
        <div className="line sf-branch">
          <GitBranch />
          {run.branch}
        </div>
      ) : null}
      {!inReview && (
        <div className="line sf-wrap">
          <Switcher
            label="Run details"
            value={tab === 'Coverage' ? 'Spec' : tab}
            onChange={select}
            options={
              hasSpec
                ? (['Spec', 'Changes', 'Activity', 'Checks', 'Knowledge'] as const)
                : (['Changes', 'Activity', 'Checks', 'Knowledge'] as const)
            }
            fit
          />
          {run.patch && (
            <small>
              {stats.files} {stats.files === 1 ? 'file' : 'files'} ·{' '}
              <span className="sf-add">+{stats.added}</span> <span className="sf-del">−{stats.removed}</span>
            </small>
          )}
        </div>
      )}
      {(tab === 'Spec' || tab === 'Coverage') && run.specKit ? (
        <SpecPanel
          key={tab + run.specKit.revisions.length}
          initialCoverage={tab === 'Coverage'}
          initialRevision={tab === 'Coverage' ? (run.specKit.approved ?? undefined) : undefined}
          initialFile={file}
          kit={run.specKit}
          runId={run.id}
          disabled={disabled}
        />
      ) : (
        <motion.div
          key={tab}
          {...update}
          className={tab === 'Knowledge' ? 'sf-results sf-knowledge-results' : 'sf-results'}
        >
          {tab === 'Knowledge' ? (
            <KnowledgePanel key={run.id} visit={visit} />
          ) : tab === 'Changes' ? (
            earlierReview ? (
              <small>Use View latest patch to inspect the current changes.</small>
            ) : run.patch ? (
              <Patch patch={run.patch} />
            ) : (
              <small>No patch to display.</small>
            )
          ) : tab === 'Activity' ? (
            <div role="log">
              {!example && <ProgressTrack run={run} />}
              {!example && run.turns?.some((t) => t.testPlan) && (
                <TestPlanHistory visits={sessionTrace([run]).visits} />
              )}
              {inReview &&
                visitTurns(visit)
                  .filter((t) => !t.userMessage && !t.discussion && t.input)
                  .map((t) => <p key={t.started}>Review instruction · {t.input}</p>)}
              {run.events.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
              {!run.events.length && (
                <small>{run.stage === 'preparing' ? 'Preparing isolated checkout…' : 'No events.'}</small>
              )}
            </div>
          ) : (
            <>
              <h3>{checks[run.check]}</h3>
              {run.check === 'auto' ? (
                <Verification visit={visit} />
              ) : earlierReview ? (
                <small>Check output was not saved for this attempt.</small>
              ) : (
                <pre>{run.checks || (!stagePrompt && run.error) || 'No check results yet.'}</pre>
              )}
            </>
          )}
        </motion.div>
      )}
      {inReview && tab === 'Changes' && !earlierReview && run.check !== 'auto' && run.checks && (
        <Disclosure label="Check output">
          <div className="sf-results" tabIndex={0}>
            <pre>{run.checks}</pre>
          </div>
        </Disclosure>
      )}
      {inReview && tab === 'Activity' && (
        <Disclosure label="Task knowledge">
          <div className="sf-results sf-knowledge-results">
            <KnowledgePanel key={run.id} visit={visit} />
          </div>
        </Disclosure>
      )}
      {confirmation ||
        (!example && (visit.current || discussingVisit(visit)) && (
          <div className="line sf-wrap">
            {!stagePrompt && live && run.stage !== 'approving' && (
              <Button variant="pill" disabled={disabled} onClick={() => decide('cancellation')}>
                <Square /> Cancel run
              </Button>
            )}
            {!live && ['specReview', 'review', 'failed', 'cancelled'].includes(run.stage) && (
              <Button variant="quiet" disabled={disabled} onClick={(e) => decide('discard', e.currentTarget)}>
                <Trash2 /> {inReview ? 'Discard run…' : 'Discard'}
              </Button>
            )}
          </div>
        ))}
      {!!run.repairs?.length && (
        <div className="sf-evidence">
          <small role="status">{repairLabel(run)}</small>
          {run.repairs.map((attempt, i) => (
            <Disclosure
              key={attempt.tree}
              label={
                'Repair ' +
                (i + 1) +
                ' · ' +
                (attempt.from === 'checking' ? 'Test failure' : 'Review findings')
              }
            >
              <div className="sf-results" tabIndex={0}>
                <p>{attempt.summary}</p>
                <pre>{attempt.feedback}</pre>
              </div>
            </Disclosure>
          ))}
        </div>
      )}
      {tab === 'Activity' && <UsageSummary run={run} />}
    </>
  )
  if (!reviewPatch)
    return (
      <div className="sf sf-detail" ref={details}>
        {content}
      </div>
    )
  const title =
    stats.files === 1 ? '1 file changed' : stats.files ? stats.files + ' files changed' : 'File changes'
  return (
    <div className="sf sf-detail ar-changes sf-patch" ref={details} data-expandable-reply>
      <div className="ar-change-head">
        <Button
          className="ar-change-summary"
          aria-expanded={expanded}
          aria-controls={patchId}
          onClick={() => select(expanded ? 'Patch summary' : 'Changes')}
        >
          <span className="ar-change-icon">
            <FileDiff aria-hidden />
          </span>
          <span className="ar-change-info">
            <span>{title}</span>
            <span className="sf-checkout">{checkout}</span>
          </span>
          <ChangeStats {...stats} />
          <motion.span
            className="line"
            aria-hidden
            animate={{ rotate: expanded ? 90 : 0 }}
            transition={transition}
          >
            <ChevronRight size={16} />
          </motion.span>
        </Button>
      </div>
      <div id={patchId}>
        <Collapse open={expanded}>
          <div className="ar-change-list sf-patch-body">{content}</div>
        </Collapse>
      </div>
    </div>
  )
}

export function Patch({ patch }: { patch: string }) {
  return (
    <pre tabIndex={0} aria-label="Git diff">
      {patch.split('\n').map((line, i) => (
        <span
          key={i}
          className={
            line.startsWith('+')
              ? 'sf-add'
              : line.startsWith('-')
                ? 'sf-del'
                : line.startsWith('@@')
                  ? 'sf-hunk'
                  : ''
          }
        >
          {line + '\n'}
        </span>
      ))}
    </pre>
  )
}
