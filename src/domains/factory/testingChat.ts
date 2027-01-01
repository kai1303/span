import { checkResult, failureClue, skippedChecks } from './checkSummary.ts'
import { stageAccess } from './codingChat.ts'
import { compactTesting } from './compactTesting.ts'
import { runStatus, stageIndex, streaming, visitTurns, type Visit } from './model.ts'

function testingInput({ legacy, connecting, turn, editable }: ReturnType<typeof stageAccess>) {
  if (legacy) return { mode: 'transcript', placeholder: 'Read-only transcript' } as const
  if (connecting && turn?.automated) return { mode: 'connecting', placeholder: 'Running checks…' } as const
  if (connecting && turn?.discussion)
    return { mode: 'answering', placeholder: 'Waiting for a reply…' } as const
  if (connecting || turn?.canSteer)
    return {
      mode: connecting ? 'connecting' : 'guide',
      placeholder: turn?.testPlan ? 'Guide the test plan…' : 'Guide this check…',
      sendMode: turn?.testPlan ? 'guide the test plan' : 'guide this check',
    } as const
  if (editable)
    return {
      mode: 'rerun',
      placeholder: 'Ask a question or request a rerun…',
      sendMode: 'ask a question or request a rerun',
    } as const
  return { mode: 'ask', placeholder: 'Ask about this attempt…', sendMode: 'ask a question' } as const
}

// A plan can finish before the runner starts. Only the current turn's
// evidence can put a specific command in progress or report its results.
function testingStatus({ run }: Visit, result: ReturnType<typeof compactTesting>) {
  const { evidence, turn } = result
  const data = turn?.evidence
  if (data) {
    const running = data.plan.find((p) => checkResult(data, p.id)?.status === 'running')
    if (running?.id === 'browser') return 'Running browser tests'
    if (running?.id === 'git') return 'Checking the patch'
    if (running) return 'Running automated tests'
    if (evidence?.completed || evidence?.interrupted) return 'Reviewing check results'
    return 'Preparing verification'
  }
  const patch = (evidence?.check ?? run.check) === 'patch'
  if (evidence?.running) return patch ? 'Checking the patch' : 'Running automated tests'
  if (evidence?.summary) return patch ? 'Reviewing the patch check' : 'Reviewing test results'
  if (run.check === 'auto') return 'Selecting checks'
  return patch ? 'Starting the patch check' : 'Starting automated tests'
}

function failureDetail(result: ReturnType<typeof compactTesting>, error: string) {
  const data = result.turn?.evidence
  const failed = data?.plan.map((p) => checkResult(data, p.id)).find((r) => r?.status === 'failed')
  const detail = failed?.detail || result.evidence?.log || ''
  const assertion = failureClue(detail)
  return (assertion || result.failures[0] || failed?.detail || error).trim().slice(0, 240)
}

export function testingChat(visit: Visit, access = stageAccess(visit)) {
  const { run, current, attempt } = visit
  const input = testingInput(access)
  const result = compactTesting(visit)
  const earlier = attempt !== (run.repairs?.length ?? 0)
  const ready = !earlier && run.stage === 'review' && !streaming(run)
  const stopped = current && run.stage === 'failed' && !streaming(run)
  const plan = visitTurns(visit).find((t) => t.testPlan)
  const planOnly = !!plan && !result.turn && !result.evidence
  const canStop = streaming(run) && (current || input.mode === 'answering')
  const codingStopped = stageIndex(run) === 1 && !streaming(run)
  const openCoding = !earlier && (codingStopped || run.stage === 'coding')
  const data = result.turn?.evidence
  const recordingRetry =
    stopped &&
    input.mode === 'rerun' &&
    data?.tree === run.tree &&
    data &&
    ['failed', 'blocked', 'timeout'].includes(checkResult(data, 'browser')?.status ?? '') &&
    data.plan.every((item) => {
      if (!item.required || item.id === 'browser') return true
      const row = checkResult(data, item.id)
      return row?.status === 'passed'
    })
  function heading() {
    if (earlier) return 'Earlier attempt'
    if (input.mode === 'answering') return 'Answering your question'
    if (stopped) return result.evidence?.summary?.failed ? 'Check failed' : 'Testing stopped'
    if (run.stage === 'cancelled' && current) return 'Testing cancelled'
    if (planOnly && run.stage !== 'checking') {
      if (plan.elapsedMs == null && current) return 'Planning tests'
      return plan.output.trim() ? 'Plan ready · No tests run' : 'No tests run'
    }
    if (run.stage === 'checking') return testingStatus(visit, result)
    if (run.stage === 'review' && !ready) return 'Review on hold'
    if (codingStopped) return 'Coding stopped'
    if (run.stage === 'failed' && stageIndex(run) === 3) return 'Review stopped'
    return runStatus(run)
  }
  function detail() {
    if (earlier) return 'This result belongs to a previous version of the patch.'
    if (input.mode === 'answering') return ''
    if (stopped) return failureDetail(result, run.error)
    if (openCoding && codingStopped)
      return run.patch
        ? 'Coding stopped before verification.'
        : 'Coding stopped before a patch was available.'
    if (openCoding && planOnly && plan.elapsedMs != null) return 'Waiting for Coding to finish.'
    if (ready && result.turn?.evidence) return skippedChecks(result.turn.evidence).join(' · ')
    if (ready && result.patchOnly && result.evidence?.summary)
      return 'Patch check only · No runtime tests run'
    return ''
  }
  return {
    ...input,
    placeholder: recordingRetry ? 'Send “Retry recording” or request a full rerun…' : input.placeholder,
    status: heading(),
    detail: detail(),
    earlier,
    ready,
    stopped,
    canStop,
    openCoding,
    turn: result.turn,
    evidence: result.evidence,
  }
}

export type TestingChat = ReturnType<typeof testingChat>
