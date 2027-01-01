import { sectionLabel } from './taskConversation'
import { deliveryStatus, intakeStatus } from './progressModel'
import { RunActions, RunDecision } from './RunDecision'
import { ReviewPrompt } from './ReviewPrompt'
import type { ReviewChat } from './reviewChat'
import type { TestingChat } from './testingChat'
import { StagePrompt } from './CodingPrompt'
import type { CodingChat } from './codingChat'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, X } from 'lucide-react'
import { Anchor, Button, Disclosure, Notice } from '../../design-system'
import { AgentApproval } from '../../design-system/AgentApproval'
import { useComposerPrompt } from '../../design-system/corner/composerPrompt'
import type { CornerMode } from '../../design-system/corner'
import type { FollowUpReply } from '../../design-system/corner/agent'
import { taskReplies, turnContent, type ReplyFooter } from './TaskReplies'
import type { ThreadEntry } from '../../design-system/corner/agent'
import { DeliveryDetails, DeliveryRecovery } from './DeliveryDetails'
import { AgentReply } from '../../design-system/replies/AgentReply'
import { ReferenceText } from '../../design-system/corner/WorkReference'
import { AgentMarkdown } from '../../design-system/replies/AgentMarkdown'
import { example } from '../workspace/repository'
import { useFactoryScope } from './FactoryScope'
import {
  active,
  checks,
  designVersion,
  discussingVisit,
  labels,
  prTarget,
  runStatus,
  taskReviewAction,
  streaming,
  visitReply,
  visitTurns,
  shortName,
  type Run,
  type Visit,
} from './model'
import { checkoutLabel, projectDocuments, taskFiles } from './intake'
import { FileChanges } from '../../design-system/replies/FileChanges'
import { draftChanges, type DraftFile } from './draftChanges'
import { triageActivity, triageRevisions } from './triageTranscript'
import { TestResults, Verification } from './TestResults'
import { reviewOutdated, testingEvidence } from './checkSummary'
import { sampleTestingReply } from './example'
import { IntakeApproval } from './StartDetails'
import { SpecPanel } from './SpecPanel'
import { ReviewRecovery, RunDetail, visitSection, type Section, type Decision } from './RunDetail'

export function triageReplies(run?: Run, mode: CornerMode = 'open', composing = false): FollowUpReply[] {
  if (!run || run.stage === 'discarded') return []
  const replies: FollowUpReply[] = triageRevisions(run).flatMap(({ turn, revision }) => {
    if (turn.elapsedMs == null) return []
    const response = triageActivity(turnContent(turn.activity).response, turn.activity)
    const id = run.id + ':' + turn.started
    response.messages.push({ id, phase: 'final_answer', status: 'complete', text: turn.output })
    response.items?.push({ id, type: 'message' })
    return [
      {
        id,
        at: turn.started + turn.elapsedMs,
        elapsedMs: turn.elapsedMs,
        reply: turn.output,
        response,
        footer: revision > 0 && (
          <RevisionChanges
            key={id}
            run={run}
            revision={revision}
            answer={turn.output}
            mode={mode}
            composing={composing}
          />
        ),
      },
    ]
  })
  // Project the live worker onto the requesting turn. Never display a partial
  // structured result or persist it as a second chat message.
  const current = run.turns?.at(-1)
  if (run.stage === 'planning' && current?.role === 'intake' && current.elapsedMs == null) {
    const response = triageActivity(turnContent(current.activity).response, current.activity)
    response.progressLabel = runStatus(run)
    response.messages = response.messages.filter((message) => message.phase === 'commentary')
    replies.push({
      id: run.id + ':' + current.started,
      at: current.started,
      elapsedMs: 0,
      pending: true,
      reply: '',
      response,
    })
  }
  return replies
}

export function taskEntries(
  visits: Visit[],
  mode: CornerMode,
  saved: boolean,
  intakeOnly: boolean,
  footer?: ReplyFooter,
): ThreadEntry[] {
  const run = visits[0]?.run
  if (!run) return []
  const revision = run.specKit?.revisions.length
  const request =
    run.specKit?.intake || run.specKit?.request.description || run.directDescription || run.title
  const entries = intakeOnly ? [] : taskReplies(visits, footer)
  if (!saved && request)
    entries.unshift({
      id: run.id + ':request',
      at: run.created,
      content: (
        <div className="cp-message">
          <div className="cp-question">
            <ReferenceText text={request} />
          </div>
        </div>
      ),
    })
  if (!intakeOnly && revision && !triageRevisions(run).length) {
    const planner = visitTurns(visits[0]).at(-1)
    entries.unshift({
      id: run.id + ':design',
      at: planner ? planner.started + (planner.elapsedMs ?? 0) : run.created + 1,
      content: <RevisionChanges run={run} revision={revision} mode={mode} composing={false} answer="" />,
    })
  }
  return entries
}

function RevisionChanges({
  run,
  revision,
  answer,
  mode,
  composing,
}: {
  run: Run
  revision: number
  answer: string
  mode: CornerMode
  composing: boolean
}) {
  const scope = useFactoryScope()
  const kit = run.specKit
  const files = useMemo(() => (kit ? draftChanges(kit, revision) : []), [kit, revision])
  const [details, setDetails] = useState<{ view: 'file'; file?: DraftFile } | { view: 'review' }>()
  const container = useRef<HTMLDivElement>(null)
  const latest = revision === kit?.revisions.length && run.stage === 'specReview'
  const ready = !example && taskReviewAction(run, revision)
  const question = latest && kit.revisions[revision - 1]?.documents.questions.trim()
  const reviewing = latest && details?.view === 'review'
  useEffect(() => {
    if (reviewing || details?.view === 'file') container.current?.scrollIntoView({ block: 'nearest' })
  }, [details, reviewing])
  if (!scope || !kit) return null
  const summary = kit.revisions[revision - 1]?.summary
  if (summary && !latest) {
    const previousQuestion = kit.revisions[revision - 1].documents.questions.trim()
    return previousQuestion && !answer.includes(previousQuestion) ? (
      <AgentMarkdown text={previousQuestion} />
    ) : null
  }
  const panel = (
    <AgentSession run={run} composing={composing} back={() => setDetails(undefined)} intakeMode={mode} />
  )
  return (
    <div className="sf sf-revision" ref={container}>
      {!summary && question && !reviewing && !details && !answer.includes(question) && (
        <AgentMarkdown text={question} />
      )}
      {summary ? (
        panel
      ) : ready ? (
        <div className="sf-plan">{panel}</div>
      ) : reviewing ? (
        panel
      ) : details?.view === 'file' ? (
        <>
          <Button variant="quiet" aria-label="Close details" onClick={() => setDetails(undefined)}>
            <X /> Close details
          </Button>
          <SpecPanel
            initialRevision={revision}
            initialFile={details.file}
            kit={kit}
            runId={run.id}
            disabled
          />
        </>
      ) : (
        <FileChanges
          files={files}
          compact={{}}
          open={(selected) =>
            setDetails(latest && !selected ? { view: 'review' } : { view: 'file', file: selected?.id })
          }
        />
      )}
    </div>
  )
}

const decisions = {
  approval: 'Create local branch',
  discard: 'Discard run',
  cancellation: 'Cancel run',
}

type Review = {
  id: string
  action: Decision
  version?: number
  stage: Run['stage']
  trigger?: HTMLButtonElement
  target?: ReturnType<typeof prTarget>
  tree?: string
  generation?: number
}

function ConfirmAction({
  run,
  confirmation,
  cancel,
  composing,
}: {
  run: Run
  composing: boolean
  confirmation: Review
  cancel: () => void
}) {
  const scope = useFactoryScope()
  const ref = useRef<HTMLDivElement>(null)
  const composer = useComposerPrompt()
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (confirmation.trigger) back.current?.focus({ preventScroll: true })
    const frame = requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [confirmation.action, confirmation.trigger])
  if (!scope) return null
  const { busy, error, request } = scope
  const { action } = confirmation
  const target = confirmation.target
  const label = target
    ? 'Push & create PR'
    : action === 'approval' && run.featureHead
      ? 'Finish locally'
      : decisions[action]
  async function submit(publish = false) {
    const updated = await request(
      '/runs/' + run.id + '/' + (publish ? 'pull-requests' : action),
      publish ? target : {},
    )
    if (updated) {
      cancel()
      if (action === 'discard' && ref.current) scope?.resume()
    }
  }
  const stale =
    confirmation.id !== run.id ||
    confirmation.version !== scope.board?.version ||
    confirmation.stage !== run.stage ||
    (action === 'approval' &&
      (run.stage !== 'review' ||
        reviewOutdated(run) ||
        confirmation.tree !== run.tree ||
        JSON.stringify(target) !== JSON.stringify(prTarget(run)) ||
        confirmation.generation !== run.verification?.generation))
  const blocked =
    action === 'cancellation'
      ? !streaming(run)
      : action === 'discard'
        ? streaming(run)
        : !!scope.blocked(run.task)
  return (
    <div
      className="sf sf-confirm"
      role="group"
      aria-label={label}
      ref={ref}
      onKeyDown={(e) => {
        if (confirmation.trigger && e.key === 'Escape' && !busy) {
          e.stopPropagation()
          e.preventDefault()
          cancel()
        }
      }}
    >
      {action === 'approval' ? (
        <div className="line sf-approval-heading">
          <strong>{target ? 'Create a pull request' : label + '?'}</strong>
          <AgentApproval compact state={stale || blocked ? 'shut' : 'wait'} />
        </div>
      ) : (
        <strong>{label + '?'}</strong>
      )}
      <div>
        {action === 'approval' ? (
          <>
            <dl className="sf-branch-info">
              <dt>Repository</dt>
              <dd>{run.github || shortName(run.path)}</dd>
              {target && (
                <>
                  <dt>PR target</dt>
                  <dd>
                    {target.github} → {target.baseBranch}
                  </dd>
                </>
              )}
              <dt>Base</dt>
              <dd>
                <code>
                  {run.baseBranch && run.baseBranch + ' · '}
                  {run.base.slice(0, 9)}
                </code>
              </dd>
              <dt>Branch</dt>
              <dd>
                <code>
                  span/{run.id}
                  {run.featureHead && ' · ' + run.featureHead.slice(0, 9)}
                </code>
              </dd>
            </dl>
            <Disclosure label="Checkout and full revision">
              <code>{run.path}</code>
              <p>{run.base}</p>
            </Disclosure>
            <p>
              {target
                ? 'Span will push the reviewed commit and open a GitHub PR with the delivery notes. Your checkout stays unchanged.'
                : 'Your current branch stays checked out. Nothing is pushed.'}
            </p>
          </>
        ) : action === 'discard' ? (
          run.featureHead ? (
            'Discard the run and its local feature branch if unchanged. Your checkout stays unchanged.'
          ) : (
            'Remove this run, its patch and output from the Factory view. Your checkout stays unchanged.'
          )
        ) : (
          'Stop this run. Your checkout stays unchanged.'
        )}
      </div>
      {stale ? (
        <Notice role="alert">Session changed. Go back and review the latest result.</Notice>
      ) : (
        error && <Notice role="alert">{error}</Notice>
      )}
      {composing && confirmation.trigger && (
        <div role="status">
          {composer.pending ? (
            'Wait for the reply before continuing.'
          ) : (
            <>
              Send or clear your unsent question before continuing.{' '}
              <Button
                variant="quiet"
                onClick={() => {
                  cancel()
                  composer.focus?.()
                }}
              >
                Finish question
              </Button>
            </>
          )}
        </div>
      )}
      <div className="line sf-wrap">
        <Button ref={back} variant="quiet" disabled={busy} onClick={cancel}>
          Go back
        </Button>
        {target && (
          <Button variant="quiet" disabled={busy || stale || blocked || composing} onClick={() => submit()}>
            Approve locally
          </Button>
        )}
        <Button
          variant="primary"
          disabled={busy || stale || blocked || composing}
          onClick={() => submit(!!target)}
        >
          {label}
        </Button>
      </div>
    </div>
  )
}

// Rebuild the session from its saved ticket and revisions, even after reloading.
// Never replay an archived chat message as a command.
export function AgentSession({
  run,
  coding,
  testing,
  reviewing,
  visit,
  back,
  discussion,
  intakeMode,
  embedded,
  composing = false,
}: {
  run: Run
  visit?: Visit
  coding?: CodingChat
  testing?: TestingChat
  reviewing?: ReviewChat
  back: () => void
  discussion?: boolean
  intakeMode?: CornerMode
  embedded?: boolean
  composing?: boolean
}) {
  const scope = useFactoryScope()
  const composer = useComposerPrompt()
  const [selectedVisit, selectVisit] = useState(visit?.id)
  const [review, setReview] = useState<Review>()
  const [file, selectFile] = useState<DraftFile>()
  if (selectedVisit !== visit?.id) {
    selectVisit(visit?.id)
    setReview(undefined)
    selectFile(undefined)
  }
  const changes = useMemo(
    () => (visit?.index === 0 && run.specKit ? draftChanges(run.specKit) : []),
    [run.specKit, visit?.index],
  )
  if (!scope) return null
  const { busy, session } = scope
  const section = file ? 'Spec' : session?.section
  const select = (tab?: Section) => {
    setReview(undefined)
    if (file) {
      selectFile(undefined)
      if (!tab) return
    }
    scope.resume(run, session?.mode, discussion ? visit?.id : session?.visitId, tab)
  }
  const decide = (action: Decision, trigger?: HTMLButtonElement) => {
    const decision = {
      id: run.id,
      action,
      stage: run.stage,
      version: scope.board?.version,
      tree: run.tree,
      target: action === 'approval' ? prTarget(run) : undefined,
      generation: run.verification?.generation,
      trigger,
    }
    setReview(decision)
  }
  const confirmation = review && (
    <ConfirmAction
      run={run}
      confirmation={review}
      composing={
        composing ||
        (!!reviewing && review.action !== 'cancellation' && !!(composer.hasDraft || composer.pending))
      }
      cancel={() => {
        setReview(undefined)
        if (review.trigger)
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) review.trigger?.focus()
          })
      }}
    />
  )
  const kit = run.specKit
  const revision = kit?.revisions.length ?? 0
  const documents = kit?.revisions.at(-1)?.documents
  const references = projectDocuments(scope.items, run.task)
  const files = documents ? taskFiles(documents.tasks) : []
  const planning = run.stage === 'planning'
  const pending = !!intakeMode && run.stage === 'specReview' && !example
  const blocked = scope.blocked(run.task)
  const disabled = busy || !!blocked
  const hasReply = !!triageRevisions(run).length
  const summary = kit?.revisions.at(-1)?.summary
  const choices = pending && !!kit?.revisions.at(-1)?.clarifications?.length
  const request = kit?.intake || kit?.request.description
  const evidence = kit && (
    <div className="sf-evidence">
      <strong>{run.base ? 'Checkout · ' + run.base.slice(0, 9) : 'Repository'}</strong>
      <p>{checkoutLabel(run.path)}</p>
      <small>{checks[run.check]}</small>
      {!!files.length && (
        <>
          <strong>Files named in tasks</strong>
          {files.map((path) => (
            <code key={path}>{path}</code>
          ))}
        </>
      )}
      {!!references.length && (
        <>
          <strong>Project documents</strong>
          <small>For your reference only. These documents stay in Span.</small>
          {references.map((row) => (
            <p key={row.id}>
              <Anchor href={'#/documents/' + encodeURIComponent(row.id)}>{row.title}</Anchor>
            </p>
          ))}
        </>
      )}
      {kit.revisions.some((row) => row.feedback) && (
        <>
          <strong>Clarification history</strong>
          {kit.revisions.slice(1).map(
            (row, i) =>
              row.feedback && (
                <div key={i}>
                  <small>
                    v{designVersion(kit, i + 1)} → v{designVersion(kit, i + 2)}
                  </small>
                  <p>{kit.revisions[i].documents.questions}</p>
                  <p>{row.feedback}</p>
                </div>
              ),
          )}
        </>
      )}
    </div>
  )
  const ready = pending && !!taskReviewAction(run)
  const discard = pending && !review && (
    <Button variant="quiet" disabled={busy} onClick={() => decide('discard')}>
      Discard run…
    </Button>
  )
  const spec = pending && kit && (
    <>
      <SpecPanel
        key={revision}
        kit={kit}
        runId={run.id}
        disabled={disabled || !!review}
        agent={{
          composing,
          approval: ready && intakeMode && (
            <IntakeApproval run={run} mode={intakeMode} disabled={disabled || composing} />
          ),
          evidence,
          discard,
        }}
      />
      {blocked && <small role="status">{blocked}</small>}
    </>
  )
  const links = (
    <div className="line sf-wrap">
      <Button variant="quiet" onClick={back}>
        {pending ? (
          <>
            <ChevronRight /> Collapse draft
          </>
        ) : (
          <>
            <ArrowLeft /> Back to chat
          </>
        )}
      </Button>
      {discard}
    </div>
  )
  const card = visit?.index === 0 && documents && !section && !planning && (
    <FileChanges
      key={revision}
      files={changes}
      compact={{}}
      actionLabel={example ? undefined : taskReviewAction(run)}
      open={(selected) => {
        if (selected) selectFile(selected.id)
        else select('Spec')
      }}
    />
  )
  if (discussion && visit) {
    const status = visit.current && intakeStatus(run)
    const planner = visitTurns(visit).at(-1)
    const live = planner && planner.elapsedMs == null && active(run)
    const work =
      planner &&
      !planning &&
      !planner.triageReply &&
      triageActivity(turnContent(planner.activity).response, planner.activity)
    return (
      <div className="sf sf-triage">
        {!example && status && active(run) && !live && !composer.pending && (
          <AgentReply
            message={{
              pending: true,
              response: { messages: [], tools: [], components: [], step: status + '…' },
            }}
          />
        )}
        {!section && <Verification visit={visit} />}
        {planner &&
          work &&
          !section &&
          (live ? (
            <AgentReply key={planner.started} message={{ pending: true, response: work }} />
          ) : planner.activity.length ? (
            <Disclosure label="Intake activity">
              <AgentReply message={{ response: work }} activityOnly />
            </Disclosure>
          ) : null)}
        {run.stage === 'failed' && run.error && !section && <Notice role="alert">{run.error}</Notice>}
        {!hasReply && !section && run.stage === 'specReview' && documents ? (
          <RevisionChanges
            key={revision}
            run={run}
            revision={revision}
            answer=""
            mode={session?.mode ?? 'open'}
            composing={composing}
          />
        ) : (
          !hasReply && card
        )}
        <RunDetail
          visit={visit}
          file={file}
          tab={section}
          select={select}
          decide={decide}
          disabled={busy}
          confirmation={confirmation}
        />
      </div>
    )
  }
  if (!pending) {
    const status =
      planning && run.base && run.turns?.at(-1)?.role === 'intake'
        ? runStatus(run)
        : planning
          ? !run.base
            ? run.path.startsWith('github:')
              ? 'Preparing GitHub checkout…'
              : 'Preparing checkout…'
            : kit?.preparingTasks
              ? 'Preparing tasks and checking coverage…'
              : kit?.designAgreed
                ? 'Preparing the specification, plan and tasks…'
                : 'Considering your message…'
          : (visit?.status ?? labels[run.stage])
    const discussing = !!visit && discussingVisit(visit)
    const working = discussing || (active(run) && (!visit || visit.current))
    const turns = visit ? visitTurns(visit) : []

    const sample =
      example && !turns.length && visit?.index === 2 && !working && !visit.run.repairs?.[visit.attempt]
        ? testingEvidence(run)
        : undefined
    const text =
      (sample && sampleTestingReply(run)) || (visit && visitReply(visit)) || (working ? '' : status)
    const response = {
      messages: text ? [{ id: 'result', text, status: 'complete' as const }] : [],
      tools: [],
      components: [],
      step: status,
    }
    const target = visit && visitSection(visit)
    const stageChat = coding ?? testing
    // Worker replies already include tool activity, commentary and results. Only fill
    // gaps where the next worker has not started or the hidden test planner is finishing.
    const last = turns.at(-1)
    const handoff =
      !example && working && (!last || last.testPlan || last.elapsedMs != null)
        ? testing && run.stage === 'coding'
          ? 'Finishing the test plan'
          : visit?.index === 4
            ? deliveryStatus(run)
            : (stageChat ?? reviewing)?.status
        : undefined
    const decision =
      visit &&
      (!streaming(run) || !visit.current) &&
      (stageChat ? (
        <StagePrompt visit={visit} chat={stageChat} />
      ) : reviewing ? (
        <ReviewPrompt visit={visit} chat={reviewing} section={section} select={select} decide={decide} />
      ) : (
        visit.index === 4 &&
        (run.stage === 'failed' || run.stage === 'review') && <DeliveryRecovery visit={visit} />
      ))
    const action = !stageChat && !reviewing && (example || visit?.index !== 4) && (
      <>
        {example && links}
        {working && target === 'Checks' && !section && (
          <Button variant="quiet" onClick={() => select('Activity')}>
            View activity
          </Button>
        )}
        {example && visit?.index === 3 ? (
          <>
            {section !== 'Activity' && (
              <Button variant="quiet" onClick={() => select('Activity')}>
                Run history
              </Button>
            )}
            {run.specKit?.review && section !== 'Coverage' && (
              <Button variant="quiet" onClick={() => select('Coverage')}>
                Coverage
              </Button>
            )}
            {run.patch && section !== 'Changes' && (
              <Button variant="quiet" onClick={() => select('Changes')}>
                Review patch
              </Button>
            )}
          </>
        ) : (
          target &&
          target !== 'Spec' &&
          target !== 'Checks' &&
          !section &&
          !card && (
            <Button variant="quiet" onClick={() => select(target)}>
              {visit?.current && run.stage === 'review' ? 'Review patch' : 'View ' + target.toLowerCase()}
            </Button>
          )
        )}
      </>
    )
    const content = (
      <div className="sf-task-end">
        {!example &&
          visit &&
          visit.index > 0 &&
          !turns.some((t) => !t.testPlan && !t.discussion) &&
          ((handoff && run.stage !== 'coding') || (!turns.length && (text || testing?.evidence))) && (
            <small className="sf-turn-label" role="heading" aria-level={3}>
              {sectionLabel(visit, visit.index === 1)}
            </small>
          )}
        {handoff && (
          <AgentReply
            message={{
              pending: true,
              response: { messages: [], tools: [], components: [], step: handoff + '…' },
            }}
          />
        )}
        {!turns.length && !handoff && (
          <>
            {example && !reviewing && (
              <div className="cp-message">
                <div className="cp-question">
                  <ReferenceText text={request || run.title} />
                </div>
              </div>
            )}
            {testing ? (
              testing.evidence && <TestResults run={run} evidence={testing.evidence} />
            ) : (
              <AgentReply message={{ response, pending: working && !text }} actions={action}>
                {reviewing && visit && !run.turns?.some((t) => t.evidence) && <Verification visit={visit} />}
                {!example && visit?.index === 4 && run.stage === 'approved' && (
                  <DeliveryDetails visit={visit} />
                )}
                {sample && <TestResults run={run} evidence={sample} />}
              </AgentReply>
            )}
          </>
        )}
        {!example && visit && (stageChat || reviewing || visit.index === 4) && (
          <>
            <RunActions visit={visit} section={section} select={select} disabled={!!confirmation} />
            <RunDecision
              run={run}
              className={
                reviewing
                  ? 'sf-review'
                  : testing
                    ? 'sf-testing'
                    : coding
                      ? 'sf-implementation'
                      : 'sf-delivery'
              }
              stop={
                stageChat?.canStop || reviewing?.canStop
                  ? (trigger) => decide('cancellation', trigger)
                  : undefined
              }
              confirmation={reviewing || review?.action === 'cancellation' ? confirmation : undefined}
            >
              {decision}
            </RunDecision>
          </>
        )}
        {!reviewing && !section && visit && (visit.index === 0 || visit.index === 3) && (
          <Verification visit={visit} />
        )}
        {card}
        {!reviewing && (!coding || example) && !section && visit && <ReviewRecovery visit={visit} />}
        {visit && (
          <RunDetail
            visit={visit}
            file={file}
            tab={section}
            select={select}
            decide={decide}
            disabled={busy}
            stagePrompt={!!stageChat || !!reviewing}
            confirmation={
              reviewing || (stageChat && review?.action === 'cancellation') ? undefined : confirmation
            }
          />
        )}
      </div>
    )
    return example && !embedded ? (
      <div className="cp-thread" data-fit-height="session">
        <div className="cp-log">{content}</div>
      </div>
    ) : (
      content
    )
  }
  return (
    <div className="sf sf-intake">
      {!ready && !summary && links}
      {!ready &&
        !summary &&
        (choices ? (
          !run.triageChat && request && <p className="sf-request">{request}</p>
        ) : (
          <div role="status">
            <strong>{runStatus(run)}</strong>
          </div>
        ))}
      {run.error && <Notice role="alert">{run.error}</Notice>}
      {confirmation || spec}
    </div>
  )
}
