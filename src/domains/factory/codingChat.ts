import { codingProgress } from './progressModel.ts'
import { codingFiles, stageReport } from './compact.ts'
import { checkResult as evidenceRow, checkSummary, verificationReady } from './checkSummary.ts'
import {
  changedLines,
  runStatus,
  reviewFeedback,
  streaming,
  visitTurns,
  type Run,
  type Visit,
} from './model.ts'

function blockedBuild(run: Run) {
  if (run.check !== 'auto' || run.stoppedAt !== 'checking' || !run.tree) return false
  const last = run.turns?.filter((t) => t.role === 'testing' && !t.discussion && !t.testPlan).at(-1)
  const data = last?.evidence
  if (!data || data.tree !== run.tree || data.generation !== run.verification?.generation) return false
  if (evidenceRow(data, 'integrity')?.status === 'blocked') return true
  return ['backend', 'cargo', 'build', 'typecheck'].some((id) =>
    ['blocked', 'timeout', 'failed'].includes(evidenceRow(data, id)?.status ?? ''),
  )
}

// The composer and the request handler must agree about what a message can do.
export function stageAccess(visit: Visit) {
  const { run, index, attempt, current } = visit
  const last = visitTurns(visit).at(-1)
  // A completed planner can be the last saved turn between Coding and
  // the first check. Never send a check question back to that planner.
  const turn = current && run.stage === 'checking' && last?.testPlan ? undefined : last
  const connecting =
    index !== 0 && streaming(run) && (turn ? turn.elapsedMs == null && !turn.canSteer : current)
  const data = turn?.evidence
  const interruptedRecording =
    index === 2 &&
    run.check === 'auto' &&
    run.stage === 'failed' &&
    run.stoppedAt === 'checking' &&
    turn?.recordingRequired &&
    !turn.discussion &&
    !turn.testPlan &&
    data &&
    data.tree === run.tree &&
    data.generation === run.verification?.generation &&
    evidenceRow(data, 'browser')?.status === 'blocked'
  const independent = index === 3 && run.profiles?.review?.provider === 'claude'
  const legacy = index !== 0 && !independent && !connecting && !turn?.threadId && !turn?.automated && !interruptedRecording
  const editable =
    attempt === (run.repairs?.length ?? 0) &&
    ((index === 1 &&
      (run.stage === 'review' ||
        (run.stage === 'failed' &&
          !!run.patch &&
          (run.repairPaused || !!reviewFeedback(run) || blockedBuild(run))))) ||
      (index === 2 &&
        !legacy &&
        !!run.patch &&
        !!run.tree &&
        run.reviewBlock == null &&
        (run.stage === 'review' || (run.stage === 'failed' && run.stoppedAt === 'checking'))))
  return { turn, connecting, legacy, editable }
}

function checkResult(run: Run) {
  if (run.check === 'patch' && run.checks.trim())
    return checkSummary('patch', run.checks, false, false).label + ' · No runtime tests run'
  if (run.check === 'auto')
    return verificationReady(run) ? 'Required checks passed' : 'Verification incomplete'
  if (!run.checks.trim()) return 'No check results'
  return checkSummary(run.check, run.checks, false, false).label
}

function messageMode({ legacy, connecting, turn, editable }: ReturnType<typeof stageAccess>) {
  if (legacy) return 'transcript'
  if (connecting) return turn?.discussion ? 'answering' : 'connecting'
  if (turn?.canSteer) return 'guide'
  return editable ? 'edit' : 'ask'
}

const prompts = {
  transcript: 'Read-only transcript',
  answering: 'Waiting for a reply…',
  connecting: 'Guide this change…',
  guide: 'Guide this change…',
  edit: 'Ask a question or use /edit for a change…',
  ask: 'Ask about this attempt…',
}
const intentions = {
  transcript: undefined,
  answering: undefined,
  connecting: 'guide active work',
  guide: 'guide active work',
  edit: 'ask a question or request an edit',
  ask: 'ask a question',
}

function codingStatus(visit: Visit, mode: keyof typeof prompts) {
  const { run, current } = visit
  if (visit.attempt !== (run.repairs?.length ?? 0)) return 'Earlier attempt'
  if (mode === 'answering') return 'Answering your question'
  if (run.stage === 'failed') {
    if (mode === 'edit') return 'Changes requested'
    if (!current) return 'Run stopped'
    return blockedTask(visit) ? 'Verification blocked' : 'Coding stopped'
  }
  if (run.stage === 'cancelled') return 'Coding cancelled'
  if (run.stage === 'coding') {
    if (visit.status.startsWith('Waiting')) return 'Finishing the test plan'
    return visit.attempt ? 'Revising the implementation' : 'Implementing changes'
  }
  if (run.stage === 'checking') return 'Checking changes'
  if (run.stage === 'review' && streaming(run)) return 'Review on hold'
  return runStatus(run)
}

export function codingChat(visit: Visit, access = stageAccess(visit)) {
  const { run, attempt, current } = visit
  const latest = attempt === (run.repairs?.length ?? 0)
  const ready = latest && run.stage === 'review' && !streaming(run)
  const stopped = current && (run.stage === 'failed' || run.stage === 'cancelled') && !streaming(run)
  const mode = messageMode(access)
  const status = codingStatus(visit, mode)
  const placeholder = prompts[mode]
  const files = ready && run.patch && changedLines(run.patch).files
  const detail = ready
    ? [files && files + (files === 1 ? ' file' : ' files'), checkResult(run)].filter(Boolean).join(' · ')
    : latest && current
      ? (codingProgress(run) ?? '')
      : ''
  return {
    mode,
    status,
    placeholder,
    sendMode: intentions[mode],
    detail,
    ready,
    stopped,
    canStop: streaming(run) && (current || mode === 'answering'),
  }
}

export type CodingChat = ReturnType<typeof codingChat>

const incomplete = 'Spec Kit did not complete the approved tasks.md checklist.'

// Older runs only included the cause in the worker report. Attribute the
// reported task to Codex and never treat it as verification evidence.
function blockedTask(visit: Visit) {
  if (!visit.run.error?.startsWith(incomplete)) return
  const output = stageReport(visit)
  if (/\bNode execution was denied\b/i.test(output))
    return output.match(/\b(T\d{3}) remains unchecked\b/)?.[1]
}

export function codingFailure(visit: Visit) {
  const { run } = visit
  const retained = run.patch ? 'The saved patch is available.' : 'No patch was saved.'
  if (run.stage === 'cancelled') return retained
  const task = blockedTask(visit)
  if (task) return 'Codex reported ' + task + ' incomplete because Node could not run. ' + retained
  if (run.error?.startsWith(incomplete)) return 'The approved checklist is incomplete. ' + retained
  return [run.error, retained].filter(Boolean).join(' ')
}

// For older records only attribute the patch when there is a single
// unambiguous implementation. An unchanged handoff can also have an output.
export function codingChanges(visit: Visit) {
  const turns = visitTurns(visit)
  const { run } = visit
  const edits = turns.filter((t) => !t.discussion)
  const fallback =
    edits.length === 1 &&
    visit.attempt === 0 &&
    !run.repairs?.length &&
    !!run.patch &&
    edits[0].elapsedMs != null &&
    !edits[0].changedFiles
  if (!fallback) return turns.map((t) => (t.discussion ? undefined : t.changedFiles))
  const files = codingFiles(visit)
  const paths = files.slice(0, 3).map((file) => file.path)
  return turns.map((t) => (t === edits[0] && files.length ? { count: files.length, paths } : undefined))
}
