import type { FactoryTurn, Run, VerificationEvidence } from './model.ts'

const count = (n: number) => n + (n === 1 ? ' test' : ' tests')

// Use runner summaries only. Individual assertion lines can include nested suites.
export function runnerTotals(log: string) {
  const totals = new Map<string, number>()
  for (const [, key, value] of log.matchAll(/^(?:ℹ|#) (tests|pass|fail|skipped) (\d+)[ \t]*$/gm))
    totals.set(key, Number(value))
  // npm runners may list failed tests before passes, unlike the Node totals above.
  const counts = /\b(\d+)[ \t]+(passed|passing|failed|failing|skipped)(?=[ \t]*(?:$|[·,|(]|\d))/gi
  // Without a Tests heading, accept only complete totals (e.g. Mocha's "2 passing (5ms)").
  const standalone = /^\d+\s+(?:pass|fail)(?:ing|ed)(?:\s+\(\d+(?:\.\d+)?(?:ms|s|m)\))?$/i
  for (const [, heading, line] of log.matchAll(/^[ \t]*(Tests:?[ \t]+)?(\d+[^\r\n]*)/gim)) {
    if (!heading && !line.split(/[·,|]/).every((part) => standalone.test(part.trim()))) continue
    for (const [, value, status] of line.matchAll(counts)) {
      const key = status.toLowerCase().replace(/^(pass|fail)(?:ed|ing)$/, '$1')
      totals.set(key, Number(value))
    }
  }
  const plain = log.match(/^(\d+) tests? passed\b(?:\s*[·,]\s*(\d+) failed)?/m)
  if (plain && !totals.has('pass')) totals.set('pass', Number(plain[1]))
  if (plain?.[2] && !totals.has('fail')) totals.set('fail', Number(plain[2]))
  return totals
}

export function checkSummary(check: Run['check'], log: string, running: boolean, failed: boolean) {
  if (check === 'patch')
    return {
      label: running ? 'Checking patch…' : failed ? 'Patch check failed' : 'Patch check passed',
      failed,
    }
  if (running) return { label: 'Running tests…', failed: false }

  const totals = runnerTotals(log)
  const passed = totals.get('pass') ?? 0
  const failures = totals.get('fail') ?? 0
  const skipped = totals.get('skipped') ?? 0
  if (totals.get('tests') === 0) return { label: 'No tests found', failed: true }
  if (failures) return { label: count(failures) + ' failed', failed: true }
  if (failed) return { label: 'Test run stopped', failed: true }
  if (!passed && skipped) return { label: count(skipped) + ' skipped', failed: false, skippedOnly: true }
  const label = passed ? count(passed) + ' passed' : 'Test command completed'
  return { label: skipped ? label + ' · ' + skipped + ' skipped' : label, failed: false }
}

type Recording = {
  index: number
  passed: boolean
  viewport: string
  completed: number
  total: number
  failure?: string
}

// A planned browser check is not proof of a recording. Only the current
// turn's saved run_playwright results can supply a playable video.
export function recordingNote(run: Run, turn: FactoryTurn) {
  const data = turn.evidence
  const browser = data && checkResult(data, 'browser')
  if (browser?.status === 'skipped') return 'No screen recording · Browser check skipped'
  const attempted =
    browser || turn.activity.some((event) => (event.tool as { name?: string })?.name === 'run_playwright')
  if (attempted) return turn.elapsedMs == null ? undefined : 'Screen recording unavailable'
  // The legacy test plan can mark recording as inapplicable. Node tests alone
  // do not rule out an additional browser check.
  const plan = run.turns?.find((t) => t.testPlan && t.attempt === turn.attempt)
  if (!data && plan && /^\s*\**(?:UI|Screen) recording:\**\s+Not applicable\b/im.test(plan.output))
    return 'Screen recording not required by the test plan'
  if (turn.elapsedMs != null) return 'No screen recording saved'
}

export function recordingLabel(videos: Recording[], index: number) {
  const video = videos[index]
  const sameView = videos.filter((v) => v.viewport === video.viewport)
  const position = sameView.indexOf(video)
  const retry = sameView[position - 1]?.failure === 'invalid_assertion'
  const attempt =
    sameView.length === 1
      ? 'Recording'
      : retry
        ? 'Retry'
        : position === 0
          ? 'First attempt'
          : 'Attempt ' + (position + 1)
  const outcome = video.passed
    ? video.completed + (video.completed === 1 ? ' step passed' : ' steps passed')
    : video.failure === 'invalid_assertion'
      ? 'Assertion error'
      : 'Failed at step ' + (video.completed + 1) + ' of ' + video.total
  return { attempt, outcome }
}

// Only summarize a recovery when every viewport ended in success.
export function recoveredRecordings(videos: Recording[]) {
  const final = new Map(videos.map((v) => [v.viewport, v.passed]))
  return videos.some((v) => !v.passed) && [...final.values()].every(Boolean)
}

export function failureClue(log: string) {
  const lines = log.split('\n')
  return (
    lines.find((line) => /^\s*(?:expected\b|assertionerror\b|error:)/i.test(line)) ||
    lines.find((line) => /^\s*(not ok\b|✖|×|FAIL\b)/i.test(line))
  )
    ?.trim()
    .slice(0, 240)
}

export function skippedChecks(data: VerificationEvidence) {
  return data.plan
    .filter((p) => p.applicable && checkResult(data, p.id)?.status === 'skipped')
    .map((p) => p.id.charAt(0).toUpperCase() + p.id.slice(1) + ' check skipped')
}

export function verificationSummary(data: VerificationEvidence) {
  const { passed, total: required } = autonomousSummary(data)
  const total = passed === required ? passed : passed + '/' + required
  const summary =
    required === 0
      ? 'No required checks selected'
      : total + (required === 1 ? ' required check passed' : ' required checks passed')
  return [summary, ...skippedChecks(data)].join(' · ')
}

export function checkResult(data: VerificationEvidence, id: string) {
  return data.results.find(
    (row) => row.id === id && row.generation === data.generation && row.tree === data.tree,
  )
}

function autonomousSummary(data: VerificationEvidence) {
  const required = data.plan.filter((p) => p.required)
  const results = required.map((p) => checkResult(data, p.id))
  const passed = results.filter((row) => row?.status === 'passed').length
  const running = results.some((row) => row?.status === 'running')
  const failed =
    !required.length || results.some((row) => !row || !['passed', 'running', 'pending'].includes(row.status))
  return {
    label: passed + '/' + required.length + ' required checks passed',
    failed,
    running,
    passed,
    total: required.length,
  }
}

export function testingTurn(run: Run, attempt: number) {
  return run.turns
    ?.filter((t) => t.role === 'testing' && t.attempt === attempt && !t.discussion && !t.testPlan)
    .at(-1)
}

export function verificationReady(run: Run) {
  if (run.check !== 'auto') return true
  const attempt = run.repairs?.length ?? 0
  const test = testingTurn(run, attempt)
  const review = run.turns
    ?.filter((t) => t.role === 'review' && t.attempt === attempt && !t.discussion)
    .at(-1)
  const data = test?.evidence
  const current = run.verification
  return !!(
    current &&
    data &&
    current.base === run.base &&
    data.tree === run.tree &&
    data.generation > 0 &&
    data.generation === current.generation &&
    test?.passedGeneration === data.generation &&
    review?.passedGeneration === data.generation &&
    current.plan.every((p) => !p.required || data.plan.some((i) => i.id === p.id && i.required)) &&
    data.plan.some((p) => p.required) &&
    data.plan.every(
      (p) =>
        !p.required ||
        data.results.some(
          (r) =>
            r.id === p.id &&
            r.tree === data.tree &&
            r.generation === data.generation &&
            r.status === 'passed',
        ),
    )
  )
}

// A saved review may refer to an older tree even though the run still awaits a decision.
export function reviewOutdated(run: Run) {
  return (
    run.stage === 'review' &&
    (!verificationReady(run) ||
      !!run.repairPaused ||
      run.reviewBlock != null ||
      !run.patch?.trim() ||
      !run.tree?.trim() ||
      !run.base?.trim() ||
      !run.checks?.trim() ||
      (!!run.specKit && (!run.specKit.approved || !run.specKit.review?.trim())))
  )
}

// Read the runner's tool events for this specific turn. Never use the model's
// prose or a previous attempt's result to decide which checks passed.
export function testingEvidence(run: Run, turn?: FactoryTurn) {
  if (turn && (turn.role !== 'testing' || turn.testPlan || turn.discussion)) return

  const data = turn?.evidence
  if (run.check === 'auto' && !data) return
  let log = turn ? '' : run.checks
  let failed = false
  let running = false
  let check = run.check
  let interrupted = false
  // Legacy snapshots only retain the worker's final log, not tool statuses.
  const command = { patch: '', node: ' and node --test', npm: ' and npm test', auto: '' }[check]
  let completed = !turn && log.split('\n', 1)[0] === 'Git patch check' + command + ' passed.'
  const videos: Recording[] = []
  turn?.activity.forEach((event, index) => {
    const tool = event.tool as Record<string, unknown> | undefined
    if (!tool) return
    if (tool.id === 'span-node_test' || tool.id === 'span-npm_test' || tool.id === 'span-git_diff_check') {
      check = tool.id === 'span-node_test' ? 'node' : tool.id === 'span-npm_test' ? 'npm' : 'patch'
      log = typeof tool.result === 'string' ? tool.result : ''
      interrupted = tool.status === 'interrupted'
      completed = tool.status === 'completed'
      failed = interrupted || tool.status === 'failed' || tool.outcome === 'failed'
      running = tool.status === 'running'
    }
    if (tool.name !== 'run_playwright' || tool.status !== 'completed' || typeof tool.result !== 'string')
      return
    try {
      const result = JSON.parse(tool.result)
      if (
        !result?.recording ||
        typeof result.passed !== 'boolean' ||
        !Number.isInteger(result.completed) ||
        !Number.isInteger(result.total)
      )
        return
      videos.push({
        index,
        passed: result.passed,
        completed: result.completed,
        total: result.total,
        viewport:
          (result.viewport === 'mobile' ? 'Mobile' : 'Desktop') + (result.theme ? ' · ' + result.theme : ''),
        failure: result.failure,
      })
    } catch {
      // The activity transcript may have shortened older tool output.
    }
  })
  if (data) {
    const status = autonomousSummary(data)
    running = status.running
    completed = !status.failed && data.results.every((r) => !['pending', 'running'].includes(r.status))
    const summary = { ...status, skippedOnly: false }
    return { log: '', running, videos, summary, check: run.check, interrupted, completed }
  }
  const summary = log || running || failed ? checkSummary(check, log, running, failed) : undefined
  if (!summary && !videos.length) return
  return { log, running, videos, summary, check, interrupted, completed }
}
