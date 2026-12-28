import { useContext, useEffect, useRef, useState } from 'react'
import { ChartNoAxesCombined, ArrowUpRight, History, RefreshCw, Undo2 } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Modal, MotionButton, Notice, Tooltip, toast } from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import { planLabel } from './learning'
import { RecommendationContext } from './Recommendation'
import { backgroundCheck, type BackgroundCheck } from './repository'
import type { Outcome } from './actionOutcomes'
import './action-history.css'

const timestamp = (at: number) =>
  new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
function describe({ receipt: a, row, ownerName }: Outcome, undo = false) {
  if (a.field === 'rejected') return (undo ? 'Remove rejection · ' : 'Rejected · ') + planLabel(a.after)
  if (a.field === 'scenario') return (undo ? 'Reverse plan · ' : 'Plan updated · ') + a.after
  if (a.field === 'comparison') return 'Compared connections · No records changed'
  if (a.field === 'created')
    return (
      (undo ? 'Remove ' : 'Created ') +
      (a.after === 'meeting' ? 'calendar entry' : 'risk') +
      (row?.start ? ' · ' + row.start + ' ' + row.time : '')
    )
  const label = {
    owner: 'Owner',
    status: 'Status',
    target: row?.kind === 'risk' ? 'Review date' : 'Delivery date',
    claim: 'Claim',
  }[a.field]
  const values = [
    (typeof a.before === 'string' && a.before) || (a.field === 'owner' ? 'Unassigned' : 'Not set'),
    ownerName || a.after || 'Not set',
  ]
  return label + ' · ' + (undo ? values.reverse() : values).join(' → ')
}

function LearningSummary({
  briefing,
  initiallyOpen,
}: {
  initiallyOpen: boolean
  briefing: NonNullable<React.ContextType<typeof RecommendationContext>>['briefing']
}) {
  const [open, show] = useState(initiallyOpen)
  const { preferences, calibration } = briefing
  const accuracy = calibration?.accuracy
  const totals = [...preferences.stats.values()]
  const n = totals.reduce((sum, s) => sum + s.approved + s.rejected, 0)
  return (
    <div className="action-learning">
      <Button variant="quiet" aria-expanded={open} onClick={() => show(!open)}>
        Learning · {n} {n === 1 ? 'decision' : 'decisions'} · {calibration?.samples ?? 0} completed{' '}
        {calibration?.samples === 1 ? 'project' : 'projects'}
      </Button>
      {open && (
        <div>
          <strong>Suggestion ranking</strong>
          {totals.map((s) => (
            <p key={s.category + s.kind}>
              {s.category} · {planLabel(s.kind)}
              <br />
              <small>
                {s.approved} approved · {s.rejected} rejected · {s.resolved} resolved · {s.followup} need
                follow-up
              </small>
            </p>
          ))}
          <p>
            Ranking uses the latest 120 distinct decisions. It takes three similar decisions to change the
            order. Outcomes count twice as much as choices. Canceling stays neutral and undo removes the
            feedback.
          </p>
          <strong>Forecast accuracy</strong>
          {accuracy ? (
            <>
              <dl className="learning-accuracy">
                <div>
                  <dt>Average miss</dt>
                  <dd>{accuracy.meanAbsoluteDays.toFixed(1)} days</dd>
                </div>
                <div>
                  <dt>Within 2 days</dt>
                  <dd>
                    {accuracy.withinTwoDays} of {accuracy.count}
                  </dd>
                </div>
                {accuracy.ranges > 0 && (
                  <div>
                    <dt>Inside range</dt>
                    <dd>
                      {accuracy.inside} of {accuracy.ranges}
                    </dd>
                  </div>
                )}
              </dl>
              <p>
                Compared with the first estimate saved for each unchanged scope.{' '}
                {accuracy.radiusDays === undefined
                  ? 'Ranges appear after ten scored forecasts.'
                  : 'At least 80% of these forecasts were within ' +
                    accuracy.radiusDays +
                    ' days of delivery. Future results can fall outside that range.'}
              </p>
            </>
          ) : (
            <p>Waiting for a tracked project to finish.</p>
          )}
          <strong>Delivery estimates</strong>
          {!calibration ? (
            <p>No recent background sample.</p>
          ) : (
            <p>
              {calibration.tracked} {calibration.tracked === 1 ? 'project' : 'projects'} being tracked.{' '}
              {calibration.samples < 5
                ? 'Waiting for five completed projects with a stable scope.'
                : calibration.baselineError === undefined
                  ? 'Waiting for later completions to check the estimate.'
                  : calibration.days
                    ? 'Adjusted by ' +
                      calibration.days +
                      ' days. In a historical check, average error fell from ' +
                      calibration.baselineError?.toFixed(1) +
                      ' to ' +
                      calibration.adjustedError?.toFixed(1) +
                      ' days.'
                    : 'The original estimate performed as well or better.'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
function BackgroundStatus({ checkedAt }: { checkedAt?: number }) {
  const [last, set] = useState<BackgroundCheck>()
  useEffect(() => {
    let current = true
    void backgroundCheck()
      .then((value) => {
        if (current) set(value)
      })
      .catch(() => {
        if (current) set(undefined)
      })
    return () => {
      current = false
    }
  }, [checkedAt])
  if (!last) return null
  const delayed = Date.now() - last.checkedAt > 30 * 60000
  return (
    <small>
      Last background check · {timestamp(last.checkedAt)}
      {!!last.forecasts && ' · ' + last.forecasts + ' delivery forecast' + (last.forecasts === 1 ? '' : 's')}
      {!!last.impacts &&
        ' · ' + last.impacts + ' risk' + (last.impacts === 1 ? '' : 's') + ' with downstream impact'}
      {last.incomplete && ' · Evidence unavailable'}
      {delayed && ' · Check overdue'}
    </small>
  )
}

export function ActionHistory({
  refresh,
  children,
  learning,
}: {
  refresh?: () => void
  children?: React.ReactNode
  learning?: boolean
}) {
  const [startLearning, setLearning] = useState(false)
  const context = useContext(RecommendationContext)
  const [open, show] = useState(false)
  const [pending, wait] = useState(false)
  const [evidence, expand] = useState<string>()
  const [error, fail] = useState('')
  const [review, select] = useState<{ action: Outcome; revision: number }>()
  const locked = useRef(false)
  const { interactive, update } = useControlMotion()
  if (!context || context.revision === undefined) return null
  const { briefing, revision, undo, reload } = context
  const { actions, followups, checks } = briefing
  const stale =
    review &&
    (review.revision !== revision ||
      (review.action.receipt.field === 'claim' && review.action.syncVersion !== checks?.syncVersion))
  const close = () => {
    fail('')
    if (review) select(undefined)
    else show(false)
  }
  function recheck() {
    briefing.refresh()
    refresh?.()
  }
  async function confirm() {
    if (!review || stale || locked.current) return
    locked.current = true
    wait(true)
    fail('')
    try {
      const { action, revision } = review
      await undo(action.receipt.id, revision, action.syncVersion)
      select(undefined)
      recheck()
      toast.success('Action undone')
    } catch (e) {
      fail((e as Error).message)
      recheck()
    } finally {
      locked.current = false
      wait(false)
    }
  }
  const accuracy = briefing.calibration?.accuracy
  const tracked = briefing.calibration?.tracked
  function openHistory(learn = false) {
    setLearning(learn)
    show(true)
    briefing.refresh()
  }
  const urgent = actions.find((a) => a.state === 'Follow up')
  return (
    <>
      <div className="line action-summary">
        {children}
        {learning && (
          <Button variant="quiet" onClick={() => openHistory(true)}>
            <ChartNoAxesCombined /> Learning
            {accuracy
              ? ' · ' + accuracy.meanAbsoluteDays.toFixed(1) + 'd avg. miss'
              : tracked
                ? ' · ' + tracked + ' tracked'
                : ''}
          </Button>
        )}
        {urgent && (
          <Button variant="quiet" className="clip action-follow" onClick={() => openHistory()}>
            <span>
              {followups} follow-up{followups === 1 ? '' : 's'}
            </span>
            <span className="clip">{urgent.title}</span>
          </Button>
        )}
        <Button className="end" variant="quiet" aria-label="Action history" onClick={() => openHistory()}>
          <History />
          Action history{actions.length ? ' · ' + actions.length : ''}
        </Button>
      </div>
      {open && (
        <Modal
          title={review ? 'Undo action' : 'Action history'}
          size={review ? 'compact' : 'regular'}
          busy={pending}
          onClose={close}
          headerAction={
            !review && (
              <Tooltip
                variant="quiet"
                hint="Check outcomes"
                aria-label="Check outcomes"
                onClick={() => {
                  void reload()
                  refresh?.()
                }}
              >
                <RefreshCw />
              </Tooltip>
            )
          }
          footer={
            review && (
              <>
                <Button variant="quiet" disabled={pending} data-initial onClick={close}>
                  Cancel
                </Button>
                <MotionButton
                  {...interactive}
                  variant="primary"
                  disabled={pending || !!stale}
                  onClick={confirm}
                >
                  {pending ? 'Undoing…' : 'Confirm undo'}
                </MotionButton>
              </>
            )
          }
        >
          <div className="action-history">
            {review ? (
              <>
                <strong>{review.action.title}</strong>
                <div>{describe(review.action, true)}</div>
                <small>Span checks the saved version again before undoing this action.</small>
                {(stale || error) && (
                  <Notice role="alert">
                    {stale ? 'The workspace changed. Review the action again.' : error}
                  </Notice>
                )}
              </>
            ) : (
              <>
                <small role="status">
                  {checks ? 'Checked ' + timestamp(checks.checkedAt) : 'Checking outcomes…'} · {followups}{' '}
                  {followups === 1 ? 'needs' : 'need'} follow-up
                </small>
                <BackgroundStatus checkedAt={checks?.checkedAt} />
                <LearningSummary briefing={briefing} initiallyOpen={startLearning} />
                {checks?.unavailable && (
                  <Notice role="alert">Knowledge history unavailable. Retry the check.</Notice>
                )}
                {!actions.length && <div>Approved actions will appear here with their results.</div>}
                {[...actions]
                  .sort((a, b) => Number(b.state === 'Follow up') - Number(a.state === 'Follow up'))
                  .map((action) => {
                    const { receipt: a, row, subject } = action
                    const id = a.field + '-' + a.id
                    const finding = action.state === 'Follow up' && checks?.matches.get(a.key)
                    return (
                      <motion.article {...update} key={id}>
                        <div className="line">
                          <strong>{action.title}</strong>
                          <small className="end" data-state={action.state}>
                            {action.state}
                          </small>
                        </div>
                        <small>
                          {timestamp(a.at)} · {describe(action)}
                          {a.undone ? ' · Undone ' + timestamp(a.undone) : ''}
                        </small>
                        <div>{action.detail}</div>
                        {finding && evidence === id && (
                          <div>
                            {finding.detail}
                            {finding.claims.slice(0, 3).map((c) => (
                              <p key={c.id}>
                                {c.title} · “{c.quote}”
                              </p>
                            ))}
                          </div>
                        )}
                        <div className="line">
                          {(subject || row) && (
                            <Button
                              variant="quiet"
                              onClick={() => {
                                show(false)
                                context.open((subject ?? row)!)
                              }}
                            >
                              Open record <ArrowUpRight />
                            </Button>
                          )}
                          {finding && (
                            <Button
                              variant="quiet"
                              aria-expanded={evidence === id}
                              onClick={() => expand(evidence === id ? undefined : id)}
                            >
                              {evidence === id ? 'Hide evidence' : 'View evidence'}
                            </Button>
                          )}
                          {action.canUndo ? (
                            <Button
                              variant="quiet"
                              className="end"
                              onClick={() => select({ action, revision })}
                            >
                              <Undo2 />
                              Undo
                            </Button>
                          ) : (
                            !a.undone &&
                            a.field !== 'comparison' && <small className="end">Undo unavailable</small>
                          )}
                        </div>
                      </motion.article>
                    )
                  })}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
