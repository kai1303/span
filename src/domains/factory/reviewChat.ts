import { checkSummary, reviewOutdated, testingTurn, verificationSummary } from './checkSummary.ts'
import { stageAccess } from './codingChat.ts'
import { changedLines, reviewFeedback, runStatus, streaming, visitTurns, type Visit } from './model.ts'

function checkScope({ run, attempt }: Visit) {
  if (run.check === 'patch') return 'Patch check only · No runtime tests run'
  if (run.check !== 'auto') return checkSummary(run.check, run.checks, false, false).label
  const evidence = testingTurn(run, attempt)?.evidence
  return evidence && verificationSummary(evidence)
}

export function reviewChat(visit: Visit, access = stageAccess(visit)) {
  const { run, current, attempt } = visit
  const { connecting, legacy, turn } = access
  const earlier = attempt !== (run.repairs?.length ?? 0)
  const live = streaming(run)
  const blocked = current && !live && !!reviewFeedback(run)
  const outdated = current && reviewOutdated(run)
  const ready = current && run.stage === 'review' && !live && !outdated
  const report = visitTurns(visit)
    .filter((t) => !t.discussion)
    .at(-1)
  const test = testingTurn(run, attempt)
  const canRetry = !!(
    current &&
    !earlier &&
    !live &&
    run.stage === 'failed' &&
    run.stoppedAt === 'verifying' &&
    run.reviewBlock == null &&
    !run.repairPaused &&
    run.tree &&
    run.patch &&
    run.base &&
    run.checks.trim() &&
    (!run.specKit || (run.specKit.approved && !run.specKit.review)) &&
    report &&
    report === run.turns?.at(-1) &&
    !report.checked &&
    report.elapsedMs != null &&
    test?.checked &&
    test.elapsedMs != null &&
    (!test.checkedTree || test.checkedTree === run.tree) &&
    (run.check !== 'auto' ||
      (test.evidence?.tree === run.tree &&
        test.passedGeneration != null &&
        test.passedGeneration === run.verification?.generation))
  )
  const canChange =
    (blocked || ready || outdated) &&
    !live &&
    !!run.turns?.some((t) => t.role === 'coding' && t.attempt === attempt && t.threadId)
  const guide = connecting || turn?.canSteer
  const status = earlier
    ? 'Earlier review · ' + visit.caption
    : blocked
      ? 'Awaiting input'
      : run.stage === 'verifying'
        ? run.specKit?.approved
          ? 'Checking the implementation against requirements'
          : 'Reviewing the changes'
        : run.stage === 'review' && live
          ? 'Review on hold'
          : run.stage === 'failed'
            ? 'Review stopped'
            : runStatus(run)
  const files = ready && changedLines(run.patch).files
  const deliveryError = current && run.stage === 'review' && run.error
  const detail =
    deliveryError ||
    (earlier
      ? run.patch
        ? 'Only the latest patch is available.'
        : 'No patch is saved for this attempt.'
      : blocked
        ? 'Ask here to clarify the finding. Answer in Coding to change the patch.'
        : outdated
          ? 'Open Testing to check the latest patch before approval.'
          : ready
            ? [files && files + (files === 1 ? ' file' : ' files'), checkScope(visit)]
                .filter(Boolean)
                .join(' · ')
            : current && run.stage === 'failed'
              ? run.error
              : '')
  return {
    earlier,
    blocked,
    ready,
    outdated,
    report,
    status,
    detail,
    canChange,
    canRetry,
    canStop: current && run.stage === 'verifying',
    placeholder: legacy ? 'Read-only transcript' : guide ? 'Guide this review…' : 'Ask about this review…',
    sendMode: legacy ? undefined : guide ? 'guide this review' : 'ask a question',
  }
}

export type ReviewChat = ReturnType<typeof reviewChat>
