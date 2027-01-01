import { discussingVisit, nextAction, runStatus, visitTurns, type Visit } from './model.ts'

// A specification belongs to the run; a patch, result or review belongs to one attempt.
export function documentsFor(visit: Visit) {
  const kit = visit.run.specKit
  if (!kit) return
  return kit.revisions[(kit.approved ?? kit.revisions.length) - 1]?.documents
}

export function stageReport(visit: Visit) {
  const turn = visitTurns(visit)
    .filter((t) => !t.discussion && !t.testPlan && !t.triageReply)
    .at(-1)
  return turn && turn.elapsedMs != null ? turn.output.trim() : ''
}

export function intakeText(visit: Visit) {
  const { run } = visit
  const kit = run.specKit
  if (kit)
    return documentsFor(visit)?.spec.trim() || kit.intake || kit.request.description || kit.request.title
  // Failed and cancelled turns are finalized with a diagnostic, not a brief.
  const ticket = run.directDescription?.trim() || run.title
  const brief = stageReport(visit)
  if (visit.current || brief === run.error || (run.stage === 'cancelled' && brief === 'Cancelled'))
    return ticket
  return brief || ticket
}

export function codingFiles(visit: Visit) {
  const { run, attempt } = visit
  if (run.repairs?.[attempt] || !run.patch) return []
  // Testing or Review can pause again after the worker accepts a new tree.
  const previous = run.repairs?.[attempt - 1]
  if (previous) {
    const retained =
      run.tree && previous.tree ? run.tree === previous.tree : run.repairPaused || visit.current
    if (retained) return []
  }
  return run.patch.split(/(?=^diff --git )/m).flatMap((diff) => {
    if (!diff.startsWith('diff --git ')) return []
    const lines = diff.split('\n')
    const start = lines.findIndex((line) => line.startsWith('@@ '))
    const headers = lines.slice(0, start < 0 ? undefined : start)
    const path =
      headers
        .find((line) => line.startsWith('+++ b/'))
        ?.slice(6)
        .split('\t')[0] ||
      headers
        .find((line) => line.startsWith('--- a/'))
        ?.slice(6)
        .split('\t')[0] ||
      headers.find((line) => line.startsWith('rename to '))?.slice(10) ||
      lines[0].split(' b/').at(-1)!
    let added = 0
    let removed = 0
    if (start >= 0) {
      for (const line of lines.slice(start)) {
        if (line.startsWith('+')) added++
        if (line.startsWith('-')) removed++
      }
    }
    return [{ path, added, removed, diff }]
  })
}

export function reviewDetails(visit: Visit) {
  const { run, current, attempt } = visit
  const repair = run.repairs?.[attempt]
  const returned = repair?.from === 'verifying'
  const delivered = !repair && (run.stage === 'approved' || run.stage === 'approving')
  const decision = current
    ? runStatus(run)
    : returned
      ? 'Returned to Coding'
      : delivered
        ? 'Approved for delivery'
        : 'Earlier review'
  const blocker = returned ? repair.feedback : current ? run.error : ''
  const findings = stageReport(visit) || (!repair && run.specKit?.review) || ''
  const action = current ? nextAction(run) : undefined
  return { decision, blocker, findings: findings !== blocker ? findings : '', action }
}

export function visitState(visit: Visit) {
  if (discussingVisit(visit)) return runStatus(visit.run)
  if (visit.current) return visit.status
  if (visit.index && visit.run.repairs?.[visit.attempt]) return 'Earlier attempt'
}

// Some structured workers wrap even progress notes in the final verdict
// schema. Only the public report belongs in the live or replayed conversation.
export function reviewCommentary(text: string) {
  if (!text.trimStart().startsWith('{')) return text
  try {
    const note = JSON.parse(text)
    return typeof note.report === 'string' ? note.report.trim() : ''
  } catch {
    return ''
  }
}
