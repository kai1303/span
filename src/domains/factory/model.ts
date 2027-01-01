import { checkSummary, reviewOutdated } from './checkSummary.ts'
import { intakeProgress } from './intakeProgress.ts'
import { tasksReady } from './taskReview.ts'
import type { Clarification } from './clarifications.ts'

export const labels = {
  planning: 'Preparing the design',
  specReview: 'Design draft',
  verifying: 'Checking specification coverage',
  preparing: 'Preparing',
  coding: 'Coding',
  checking: 'Checking',
  review: 'Ready for review',
  approving: 'Delivering changes',
  approved: 'Approved',
  cancelled: 'Cancelled',
  discarded: 'Discarded',
  failed: 'Failed',
}

export const checks = {
  patch: 'Git patch check only',
  node: 'Git + node --test',
  npm: 'Git + npm test',
  auto: 'Autonomous',
}
export type SpecKit = {
  preparingTasks?: boolean
  designAgreed?: boolean
  intake?: string
  version: string
  request: { ticket: string; title: string; description: string }
  revisions: {
    summary?: boolean
    feedback: string
    clarifications?: Clarification[]
    documents: Record<'research' | 'spec' | 'plan' | 'tasks' | 'analysis' | 'questions', string>
  }[]
  approved: number | null
  review: string
}
export type AgentRole = 'intake' | 'coding' | 'testing' | 'review' | 'delivery'
export type AgentProfile = {
  provider?: 'codex' | 'claude'
  instructions: string
  model: string
  effort?: string
  skill: { agent: 'codex'; name: string; id: string } | null
  disabled: string[]
}
export type CheckItem = {
  id: string
  applicable: boolean
  required: boolean
  reason: string
}
export type VerificationEvidence = {
  generation: number
  tree: string
  plan: CheckItem[]
  results: {
    id: string
    tree: string
    generation: number
    status: string
    detail: string
    elapsedMs: number
    retries: number
    reusedFrom?: number
  }[]
}
export type FactoryTurn = {
  changedFiles?: { count: number; paths: string[] }
  evidence?: VerificationEvidence
  passedGeneration?: number
  checked?: boolean
  checkedTree?: string
  threadId?: string
  canSteer?: boolean
  triageReply?: boolean
  testPlan?: boolean
  automated?: boolean
  implementationVisit?: number
  recordingRequired?: boolean
  discussion?: boolean
  userMessage?: boolean
  role: AgentRole
  attempt: number
  input: string
  output: string
  started: number
  elapsedMs: number | null
  preview?: string
  activity: Record<string, unknown>[]
  shortened?: boolean
}
export type Run = {
  factoryProfile?: import('./factoryProfiles.ts').AppliedProfile
  sharedImplementation?: boolean
  triageChat?: string
  turns?: FactoryTurn[]
  usage?: import('./usage.ts').Invocation[]
  profiles?: Partial<Record<AgentRole, AgentProfile>>
  specKit?: SpecKit
  id: string
  task: string
  title: string
  directDescription?: string
  github?: string
  path: string
  created: number
  check: keyof typeof checks
  verification?: { base: string; plan: CheckItem[]; generation: number }
  stage: keyof typeof labels
  base: string
  tree?: string
  patch: string
  summary: string
  checks: string
  events: string[]
  repairPaused?: boolean
  reviewBlock?: number
  repairs?: { from: 'checking' | 'verifying'; feedback: string; summary: string; tree: string }[]
  stoppedAt?: 'planning' | 'preparing' | 'coding' | 'checking' | 'verifying' | 'approving'
  error: string
  branch: string
  baseBranch?: string
  featureHead?: string
  pullRequest?: number
  commit?: string
}
export function prTarget(run: Run) {
  const { github, baseBranch, featureHead: head, tree } = run
  if (github && baseBranch && head && head !== run.base && tree && run.branch === 'span/' + run.id)
    return { github, baseBranch, head, tree }
}

export type Board = {
  profiles?: Partial<Record<AgentRole, AgentProfile>>
  version: number
  runLimit: number
  factoryProfiles?: import('./factoryProfiles.ts').ProfileSettings
  queue: Pick<Run, 'id' | 'task' | 'title' | 'path' | 'check' | 'factoryProfile'>[]
  repositories: string[]
  origins?: Record<string, string>
  available?: string[]
  runs: Run[]
}
export const active = (run: Run) =>
  ['planning', 'preparing', 'coding', 'checking', 'verifying', 'approving'].includes(run.stage)

// The server also marks legacy decisions. Never infer a block from error text.
export function reviewFeedback(run: Run) {
  if (
    run.stage !== 'failed' ||
    run.stoppedAt !== 'verifying' ||
    run.reviewBlock == null ||
    !run.base?.trim() ||
    !run.patch?.trim() ||
    !run.tree?.trim() ||
    !run.checks?.trim()
  )
    return
  const attempt = run.repairs?.length ?? 0
  const review = run.turns?.[run.reviewBlock]
  const coding = run.turns?.filter((t) => t.role === 'coding').at(-1)
  if (
    review?.role === 'review' &&
    !review.discussion &&
    review.elapsedMs != null &&
    review.attempt === attempt &&
    review === run.turns?.filter((t) => t.role === 'review').at(-1) &&
    coding?.attempt === attempt &&
    coding.threadId &&
    /^[\w-]{1,160}$/.test(coding.threadId)
  )
    return review.output?.trim()
}

// Keep the stream open while the read-only turn decides whether to hand off.
export function codingDiscussion(run: Run) {
  const turn = run.turns?.at(-1)
  return (
    (run.stage === 'review' || (run.stage === 'failed' && !!run.repairPaused) || !!reviewFeedback(run)) &&
    turn?.role === 'coding' &&
    turn.elapsedMs == null
  )
}
export function testingDiscussion(run: Run) {
  const turn = run.turns?.at(-1)
  return turn?.role === 'testing' && !!turn.discussion && turn.elapsedMs == null
}
export const streaming = (run: Run) => active(run) || codingDiscussion(run) || testingDiscussion(run)

// Leave HTTP/1.1 connections free for writes, navigation and other tabs.
// The full board carries the same live overlay for jobs outside this pair.
export function liveUpdates(live: Run[], selected?: string) {
  const ids = live.slice(0, 2).map((run) => run.id)
  if (selected && !ids.includes(selected) && live.some((run) => run.id === selected)) ids[1] = selected
  return { ids: ids.join(','), refreshMs: live.length > ids.length ? 2000 : 15000 }
}

export function capacity(board?: Pick<Board, 'runs' | 'runLimit' | 'queue'>) {
  const { runs = [], runLimit = 4, queue = [] } = board ?? {}
  const live = runs.filter(streaming)
  const full = live.length >= runLimit
  function duplicate(task: string) {
    if (live.some((r) => r.task === task)) return 'This task is already running.'
    if (queue.some((q) => q.task === task)) return 'This task is already queued.'
  }
  // Only explicit new submissions can wait. Resuming a stage needs a slot.
  function blocked(task: string) {
    return duplicate(task) ?? (full ? 'Wait for a free run slot.' : undefined)
  }
  return { live, full, runLimit, queue, duplicate, blocked }
}

export const reconnecting = (run: Run) => active(run) && run.events?.at(-1) === 'Waiting for connection…'

export function runStatus(run: Run) {
  if (reconnecting(run)) return 'Reconnecting to Codex…'
  if (run.stage === 'planning') {
    const turn = run.turns?.at(-1)
    if (turn?.role === 'intake' && turn.elapsedMs == null)
      return intakeProgress(turn.activity).status ?? labels.planning
    return labels.planning
  }
  if (run.stage === 'specReview') {
    if (run.specKit?.revisions.at(-1)?.documents.questions.trim()) return 'Open questions'
    if (run.specKit?.revisions.at(-1)?.summary) return 'Discussing the design'
    return taskReviewAction(run) ? 'Tasks ready' : labels.specReview
  }
  if (codingDiscussion(run)) return 'Coding discussion'
  if (testingDiscussion(run)) return 'Testing discussion'
  if (reviewFeedback(run)) return 'Awaiting input'
  if (reviewOutdated(run)) return 'Verification out of date'
  if (run.stage === 'review' && run.error) return 'Delivery failed'
  return planningTests(run) ? 'Coding and test planning' : labels[run.stage]
}

// A stream cannot resurrect a finished job, replace another row or add a run.
export function mergeEvent(board: Board, id: string, event: Run) {
  if (event.id !== id || !board.runs.some((r) => r.id === id && streaming(r))) return board
  return { ...board, runs: board.runs.map((r) => (r.id === id ? event : r)) }
}

// Keep events that arrived during a fetch (including a sibling's write).
// A committed completion always wins over transient progress.
export function mergeBoard(current: Board | undefined, incoming: Board, started: Board | undefined) {
  if (!current) return incoming
  if (incoming.version < current.version) return current
  const runs = incoming.runs.map((row) => {
    const latest = current.runs.find((r) => r.id === row.id)
    if (!latest || !streaming(row)) return row
    const original = started?.runs.find((r) => r.id === row.id)
    return original && latest !== original && streaming(latest) ? latest : row
  })
  return { ...incoming, runs }
}

export function discussingVisit(visit: Visit) {
  return (
    visit.attempt === (visit.run.repairs?.length ?? 0) &&
    ((visit.index === 1 && codingDiscussion(visit.run)) ||
      (visit.index === 2 && testingDiscussion(visit.run)))
  )
}
export const shortName = (path: string) => path.split('/').at(-1)
export const date = (value: number) =>
  new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export function changedLines(patch: string) {
  const lines = patch.split('\n')
  return {
    files: lines.filter((l) => l.startsWith('diff --git ')).length,
    added: lines.filter((l) => l.startsWith('+') && !l.startsWith('+++ ')).length,
    removed: lines.filter((l) => l.startsWith('-') && !l.startsWith('--- ')).length,
  }
}

export const stages = [
  { name: 'Intake', color: 'var(--link)' },
  { name: 'Coding', color: '#6dd9e1' },
  { name: 'Testing', color: '#add985' },
  { name: 'Review', color: 'var(--warning)' },
  { name: 'Delivery', color: 'var(--negative)' },
]

const stagesBeforeStop = { planning: 0, preparing: 0, coding: 1, checking: 2, verifying: 3, approving: 4 }

export function repairLabel(run: Run) {
  const n = run.repairs?.length
  if (!n) return ''
  return active(run) && run.stage !== 'approving'
    ? 'Automatic repair ' + n + ' of ' + (run.factoryProfile?.repairs ?? 3)
    : n + (n === 1 ? ' automatic repair' : ' automatic repairs')
}

export function stageIndex(run: Run) {
  switch (run.stage) {
    case 'planning':
    case 'specReview':
    case 'preparing':
      return 0
    case 'coding':
      return 1
    case 'checking':
      return 2
    case 'verifying':
    case 'review':
      return 3
    case 'approved':
    case 'approving':
      return 4
    case 'discarded':
      return -1
    case 'cancelled':
    case 'failed':
      if (run.stoppedAt) return stagesBeforeStop[run.stoppedAt]
      if (run.specKit && !run.specKit.approved) return 0
      if (
        run.specKit &&
        run.checks &&
        run.events.includes('Comparing the checked patch with the approved specification')
      )
        return 3
      if (run.events.includes('Inspecting changes and running checks')) return 2
      return run.base ? 1 : 0
  }
}

export function planningTests(run: Run) {
  return (
    run.stage === 'coding' &&
    !run.repairs?.length &&
    !run.turns?.some((t) => t.role === 'testing' && !t.testPlan) &&
    run.turns?.find((turn) => turn.testPlan)
  )
}

// Each retry appends visits. Their IDs stay stable across updates and reloads.
export function sessionTrace(runs: Run[]) {
  const sessions = runs.filter((run) => run.stage !== 'discarded').sort((a, b) => a.created - b.created)
  const links: { from: string; to: string }[] = []
  const visits = sessions.flatMap((run, slot) => {
    const current = stageIndex(run)
    const statusLabel =
      run.stage === 'review' ||
      run.reviewBlock != null ||
      run.stage === 'specReview' ||
      run.stage === 'planning'
        ? runStatus(run)
        : labels[run.stage]
    const plan = run.turns?.find((turn) => turn.testPlan)
    const parallel = planningTests(run)
    // Reopening Coding keeps every existing visit on the ring, including prior reviews.
    const furthest = (attempt: number) =>
      (run.turns ?? []).reduce(
        (last, turn) =>
          turn.attempt === attempt
            ? Math.max(
                last,
                stages.findIndex((s) => s.name.toLowerCase() === turn.role),
              )
            : last,
        0,
      )
    const last = Math.max(
      run.stage === 'review' && run.error ? 4 : current,
      furthest(run.repairs?.length ?? 0),
    )
    const path = [{ index: 0, attempt: 0 }]
    const repairs = run.repairs ?? []
    for (const [attempt, repair] of repairs.entries()) {
      for (let index = 1; index <= Math.max(furthest(attempt), repair.from === 'checking' ? 2 : 3); index++)
        path.push({ index, attempt })
    }
    for (let index = 1; index <= last; index++) path.push({ index, attempt: repairs.length })
    return path.map(({ index, attempt }, order) => {
      const id = run.id + ':' + order
      if (order === 2 && plan) {
        links.push({ from: run.id + ':0', to: id })
        if (run.turns?.some((turn) => turn.role === 'testing' && !turn.testPlan))
          links.push({ from: run.id + ':1', to: id })
      } else if (order > 0) links.push({ from: run.id + ':' + (order - 1), to: id })
      let status: string = statusLabel
      if (parallel && index === 2)
        status = parallel.elapsedMs == null ? 'Planning tests' : 'Waiting for implementation'
      if (parallel && index === 1 && run.turns?.some((t) => t.role === 'coding' && t.elapsedMs != null))
        status = 'Waiting for test plan'
      if (index === 2 && run.stage === 'checking') status = 'Running tests'
      const caption = index && repairs.length ? (attempt ? 'Repair ' + attempt : 'Initial attempt') : ''
      return {
        id,
        order,
        run,
        slot,
        stage: stages[index],
        index,
        attempt,
        caption,
        status,
        current: attempt === repairs.length && (index === current || (!!parallel && index === 2)),
      }
    })
  })
  return { visits, links, count: sessions.length }
}

export type Visit = ReturnType<typeof sessionTrace>['visits'][number]

export function recoveryVisit(run: Run) {
  if (!reviewFeedback(run) || streaming(run)) return
  return sessionTrace([run]).visits.find((v) => v.index === 1 && v.attempt === (run.repairs?.length ?? 0))
}

// Version 8 UUIDs keep the chat archive separate from random v4 chats.
// The final byte holds the stable visit order within the run.
export function visitChatId({ run, order }: Pick<Visit, 'run' | 'order'>) {
  if (order === 0 && run.triageChat) return run.triageChat
  const id = run.id
  return id.slice(0, 14) + '8' + id.slice(15, -2) + order.toString(16).padStart(2, '0')
}

export function visitTurns(visit: Visit) {
  return (
    visit.run.turns?.filter(
      (turn) => turn.role === visit.stage.name.toLowerCase() && turn.attempt === visit.attempt,
    ) ?? []
  )
}

export function visitActivity(visit: Visit): 'working' | 'approval' | undefined {
  const { run } = visit
  if (discussingVisit(visit)) return 'working'
  if (!visit.current) return
  if (run.stage === 'review') return 'approval'
  if (!active(run)) return
  // Parallel Coding and Testing can each finish while the other is still running.
  const turn = visitTurns(visit).at(-1)
  if (turn?.elapsedMs == null || (turn.testPlan && run.stage === 'checking')) return 'working'
}

export function visitReply(visit: Visit) {
  const { run, index, attempt, current } = visit
  if (current && run.error) return reviewFeedback(run) || run.error
  const turn = visitTurns(visit).at(-1)
  if (turn?.output) return turn.output
  const prior = run.repairs?.[attempt]
  if (index === 0) {
    const spec = run.specKit?.revisions.at(-1)?.documents.spec
    return spec ? specPreview(spec).summary : current ? '' : 'Intake complete.'
  }
  if (index === 1) return prior?.summary || (!prior && run.summary) || ''
  if (index === 2) {
    if (run.check === 'auto') return current && active(run) ? '' : 'Inspect Autonomous evidence.'
    const subject = run.check === 'patch' ? 'The patch check' : 'The tests'
    if (prior?.from === 'checking') return subject + ' failed. I sent the failure back to Coding.'
    if (current && active(run)) return ''
    if (!prior && !current && run.checks) {
      const summary = checkSummary(run.check, run.checks, false, false)
      return summary.label + (run.check === 'patch' ? '. Runtime tests did not run.' : '.')
    }
    return current ? '' : subject + ' passed.'
  }
  if (index === 3)
    return prior?.feedback || run.specKit?.review || (current && active(run) ? '' : run.summary)
  if (run.stage !== 'approved') return ''
  if (run.pullRequest) return 'Created pull request #' + run.pullRequest + '.'
  return run.branch ? 'Local branch ready · ' + run.branch : ''
}

export const ticketLabel = (id: string) => (id.length > 16 ? 'TASK-' + id.slice(0, 8).toUpperCase() : id)

// Snapshot indices guard approvals and file history. Tasks-only snapshots keep
// the number of the design they were prepared for, including older sessions.
export function designVersion(kit: SpecKit, revision = kit.revisions.length) {
  return kit.revisions.slice(0, revision).filter((row, i) => !i || row.feedback || !row.documents?.tasks)
    .length
}

export function taskReviewAction(run: Run, revision = run.specKit?.revisions.length) {
  if (run.stage !== 'specReview' || !run.specKit || revision !== run.specKit.revisions.length) return
  if (tasksReady(run.specKit.revisions.at(-1)?.documents)) return 'Review tasks'
}

export function nextAction(run: Run) {
  if (streaming(run)) return
  // An Intake draft is part of the discussion. Only its reply offers task review.
  if (run.stage === 'specReview') return
  if (run.stage === 'review') return reviewOutdated(run) ? 'Check verification' : 'Review patch'
  if (reviewFeedback(run)) return 'Return to Coding'
  if (run.stage === 'failed') return 'Inspect failure'
}

export function sessionAge(created: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - created) / 60000)
  if (!minutes) return 'Started just now'
  if (minutes < 60) return 'Started ' + minutes + 'm ago'
  if (minutes < 1440) return 'Started ' + Math.floor(minutes / 60) + 'h ago'
  return 'Started ' + Math.floor(minutes / 1440) + 'd ago'
}

// Keep the preview extractive. The original Markdown stays available for review.
export function specPreview(spec: string) {
  const lines = spec.split('\n')
  const opening =
    lines.find((line) => /^(?:[-*] )?\**FR-\d+/i.test(line.trim())) ??
    lines.find((line) => line.trim() && !/^\s*(#|\||<!--)/.test(line))
  const summary = (opening ?? '').replace(/[*_`]/g, '').trim()
  const heading = lines.findIndex((line) => /^#+\s+.*\bassumptions?\b/i.test(line))
  const end = lines.findIndex((line, i) => i > heading && /^#+\s/.test(line))
  const assumptions =
    heading < 0
      ? ''
      : lines
          .slice(heading + 1, end < 0 ? undefined : end)
          .join('\n')
          .trim()
  return {
    summary: summary.length > 180 ? summary.slice(0, 177) + '…' : summary,
    requirements: new Set(spec.match(/\bFR-\d+\b/g)).size,
    assumptions,
  }
}
