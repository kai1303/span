import type { AgentTool } from '../../design-system/replies/response.ts'
import { runningTool } from '../../design-system/replies/toolSummary.ts'
import { checkSummary, runnerTotals, testingEvidence } from './checkSummary.ts'
import { active, visitTurns, type Visit } from './model.ts'

export function compactTesting(visit: Visit) {
  const { run, attempt, current } = visit
  const repair = run.repairs?.[attempt]
  const turns = visitTurns(visit).filter((t) => !t.discussion)
  const plan = turns.find((t) => t.testPlan)
  const turn = turns.filter((t) => !t.testPlan).at(-1)
  const working = current && active(run)
  const stopped = current && (run.stage === 'failed' || run.stage === 'cancelled')
  const returned = repair?.from === 'checking'
  // Legacy snapshots have a final check log but no tool activity. Never assign
  // that log to a plan, an in-flight rerun or a visit before a repair.
  const recorded = turn && testingEvidence(run, turn)
  if (run.check === 'auto')
    return {
      turn,
      plan: plan?.output,
      returned,
      feedback: returned ? repair.feedback : '',
      failures: [],
      patchOnly: false,
      evidence: recorded,
    }
  const saved = !repair && !working && (!plan || turn) && run.checks.trim() ? testingEvidence(run) : undefined
  const result = recorded?.summary ? recorded : saved
  const videos = recorded?.videos ?? []
  const log = result?.log ?? ''
  const check = result?.check ?? run.check
  const running = !!result?.running && working
  const totals = check !== 'patch' && !running ? runnerTotals(log) : new Map<string, number>()
  // The worker marks both assertion failures and runner stops as interrupted.
  // Only a runner stop prefixes the log with the error that stopped this visit.
  const runnerStopped = stopped && !!run.error && log.startsWith(run.error + '\n')
  // Cancellation can also happen while the agent analyzes a finished check.
  const cancelled = stopped && run.stage === 'cancelled' && !recorded?.summary && !result?.completed
  const interrupted =
    (result?.running && !working) ||
    ((result?.interrupted || cancelled) && (runnerStopped || !totals.get('fail')))
  const failed = !!result?.summary?.failed || !!interrupted || (stopped && !result?.completed)
  const summary = result && checkSummary(check, log, running, failed)
  if (summary && interrupted)
    summary.label = check === 'patch' ? 'Patch check interrupted' : 'Tests interrupted'
  const counts = ['pass', 'fail', 'skipped']
    .filter((key) => totals.has(key))
    .map((key) => totals.get(key) + ' ' + (key === 'pass' ? 'passed' : key === 'fail' ? 'failed' : key))
  if (summary && counts.length > 1 && totals.get('tests') !== 0) {
    const status = interrupted || (failed && !totals.get('fail')) ? summary.label + ' · ' : ''
    summary.label = status + counts.join(' · ')
  }
  const failures = log
    .split('\n')
    .filter((line) => /^\s*(not ok\b|✖|×|FAIL\b|error:|AssertionError)/i.test(line))
    .slice(0, 3)
    .map((line) => line.trim().slice(0, 180))
  const evidence = result || recorded
  return {
    turn,
    plan: plan?.output,
    returned,
    feedback: returned ? repair.feedback : '',
    failures,
    patchOnly: check === 'patch',
    evidence: evidence && { ...evidence, running, interrupted, summary, videos },
  }
}

export const runnerCommand = {
  node: 'node --test',
  npm: 'npm test',
  patch: 'git diff --cached --check HEAD --',
  auto: 'Autonomous',
}

// One owner per check. Live calls use the normal agent tool animation and
// command details. The saved results own the log once the command finishes.
export function testingTools(
  tools: AgentTool[],
  evidence: ReturnType<typeof testingEvidence>,
  pending: boolean,
) {
  if (!evidence?.summary || evidence.check === 'auto') return { tools, showResults: true }
  const id = { node: 'span-node_test', npm: 'span-npm_test', patch: 'span-git_diff_check' }[evidence.check]
  const live = pending && evidence.running && tools.some((t) => t.id === id && runningTool(t))
  if (!live) return { tools: tools.filter((t) => t.id !== id), showResults: true }
  return {
    tools: tools.map((t) => (t.id === id ? { ...t, runningCommand: runnerCommand[evidence.check] } : t)),
    showResults: false,
  }
}
