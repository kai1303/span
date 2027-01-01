import { measuredRunTokens } from '../src/domains/factory/usage.ts'

// Score an isolated Factory run against its scenario. Never export prompts, paths or logs.
export const promptVersion = 'span-factory/v45'

export function scoreFactoryRun(run, { name, stage, files, repairs = [], clarification = false }) {
  const turns = run.turns ?? []
  const attempts = (run.repairs ?? []).map((r) => r.from)
  const tools = turns.flatMap((turn) => turn.activity.flatMap((e) => (e.tool ? [e.tool] : [])))
  const tokens = run.usage || turns.some((turn) => turn.automated)
    ? measuredRunTokens(run)
    : legacyTokens(turns)
  const changed = run.patch.split('\n').filter((line) => line.startsWith('diff --git '))
  const requested = tools.filter((t) => t.name === 'request_human_input').length
  const questions = run.specKit?.revisions.filter((r) => r.documents.questions.trim()).length ?? 0
  const checks = {
    version: turns.length > 0 && turns.every((t) => t.promptVersion === promptVersion),
    outcome: run.stage === stage,
    approval: stage === 'approved' ? !!run.branch && !!run.commit : !run.commit && !run.pullRequest && run.stage !== 'approved',
    scope:
      changed.length === files.length &&
      files.every((file) => changed.includes(`diff --git a/${file} b/${file}`)),
    repairPath: attempts.length === repairs.length && attempts.every((from, i) => from === repairs[i]),
    clarification: Boolean(questions) === clarification,
    complete: turns.every((t) => t.output && Number.isFinite(t.elapsedMs)),
  }
  return {
    name,
    version: promptVersion,
    failed: Object.keys(checks).filter((key) => !checks[key]),
    unexpectedRepairs: attempts.filter((from, i) => repairs[i] !== from).length,
    toolCalls: tools.length,
    humanRequests: questions + requested,
    activeMs: turns.reduce((n, t) => n + (t.elapsedMs ?? 0), 0),
    tokens,
  }
}

// Older benchmark fixtures recorded only cumulative per-thread counters.
function legacyTokens(turns) {
  const threads = [
    ...new Map(
      turns.map((turn, i) => [turn.threadId ?? (turn.role === 'coding' ? 'coding' : i), turn]),
    ).values(),
  ]
  return threads.length && threads.every((t) => Number.isSafeInteger(t.threadTokens))
    ? threads.reduce((n, t) => n + t.threadTokens, 0)
    : null
}
