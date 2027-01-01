import { reviewOutdated } from './checkSummary.ts'
import { stageIndex, stages, type Run } from './model.ts'

// One foreground step per run, independent of the selected transcript entry
// or the number of workers. A saved test plan is not a completed check.
export function runSteps(run: Run) {
  const index = stageIndex(run)
  const done = run.stage === 'approved' && !!run.branch
  const stopped = run.stage === 'failed' || run.stage === 'cancelled'
  const stale = reviewOutdated(run)
  const blocked = stopped || stale || (run.stage === 'review' && !!run.error)
  return stages.map(({ name }, i) => {
    const state =
      i === index && !done
        ? blocked
          ? 'blocked'
          : 'current'
        : stale && i === 2
          ? 'outdated'
          : i < index || done
            ? 'complete'
            : 'upcoming'
    return { name, state } as const
  })
}

// Match the ownership rules used for the approved checklist in factory/native.
// Testing owns browser planning, recording and execution. Mixed edits stay in Coding.
function testingOnly(description: string) {
  const legacy =
    /^(?:\[(?:P|US\d+)\] +)*(?:run|execute|verify)\b.*\b(?:node --test|npm test|cargo test|run_playwright|playwright|test suite)\b/i
  const browser =
    /^(?:\[(?:P|US\d+)\] +)*(?:plan|record|capture|prepare)\b.*\b(?:browser (?:flow|check|test|recording)s?|screen recording|playwright|run_playwright)\b/i
  const edit =
    /\b(?:add|author|change|create|delete|edit|extend|fix|implement|modify|refactor|remove|replace|update|write)\b/i
  return (
    (description.startsWith('[Testing] ') || legacy.test(description) || browser.test(description)) &&
    !edit.test(description)
  )
}

export function codingProgress(run: Run) {
  const kit = run.specKit
  if (run.stage !== 'coding' || !kit?.approved || run.repairs?.length) return
  const tasks = kit.revisions[kit.approved - 1]?.documents.tasks ?? ''
  const ids = new Set<string>()
  for (const [, id, text] of tasks.matchAll(/^- \[ \] (T\d{3}) +(.+)$/gm)) {
    if (!testingOnly(text.trim())) ids.add(id)
  }
  if (!ids.size) return
  // Only use an explicit report from this implementation. A previous patch's
  // checklist and a pending test plan say nothing about the current edit.
  const coding = run.turns?.filter((t) => t.role === 'coding' && !t.discussion) ?? []
  if (coding.length > 1) return
  const worker = coding[0]
  const report = worker?.preview?.match(/^T001[–-]T(\d{3}) (?:are implemented|are complete)\b/)
  const n = Number(report?.[1])
  if (
    worker &&
    worker.elapsedMs == null &&
    n > 0 &&
    n <= ids.size &&
    Array.from({ length: n }, (_, i) => 'T' + String(i + 1).padStart(3, '0')).every((id) => ids.has(id))
  )
    return n + '/' + ids.size + ' tasks'
  return ids.size + (ids.size === 1 ? ' task' : ' tasks')
}

export function intakeStatus(run: Run) {
  if (run.stage === 'preparing')
    return run.specKit?.approved ? 'Setting up the workspace' : 'Preparing the project'
  if (run.stage === 'planning') {
    if (run.specKit?.preparingTasks) return 'Preparing the task list'
    if (run.specKit?.designAgreed) return 'Preparing the specification, plan and tasks'
    return run.specKit ? 'Considering your message' : 'Preparing the implementation plan'
  }
  if (run.stage === 'specReview')
    return run.specKit?.revisions.at(-1)?.documents.questions.trim()
      ? 'Waiting for your input'
      : run.specKit?.revisions.at(-1)?.summary
        ? 'Discussing the design'
        : 'Review the plan'
  if (run.stage === 'cancelled') return 'Planning cancelled'
  if (run.stage === 'failed') return 'Planning stopped'
}

export function deliveryStatus(run: Run) {
  if (run.stage === 'approved' && run.pullRequest) return 'Pull request #' + run.pullRequest + ' created'
  if (run.stage === 'approved') return run.branch ? 'Local branch ready' : 'Branch details unavailable'
  if (run.stage === 'approving') {
    const delivery = run.turns?.filter((t) => t.role === 'delivery' && !t.discussion).at(-1)
    if (delivery?.elapsedMs == null) return 'Preparing the pull request draft'
    if (run.events.at(-1) === 'Creating the pull request on GitHub')
      return 'Creating the pull request on GitHub'
    return run.featureHead ? 'Verifying the reviewed commit' : 'Creating the local branch'
  }
  if (run.stage === 'cancelled') return 'Delivery cancelled'
  return 'Delivery failed'
}
