import { resolveProfile, names } from './factoryProfiles.ts'
import { roles, type SessionMetric } from './metrics.ts'
import type { Run } from './model.ts'
import type { RoutingRule } from './routingApproval.ts'

const astra = { model: 'gpt-6.3-astra', effort: 'high' }
export const exampleRollout: RoutingRule = {
  role: 'intake',
  profile: 'quality',
  repository: 'example',
  check: 'auto',
  specKit: true,
  share: 50,
  rolloutId: 'sample-intake',
  route: { from: astra, to: { ...astra, effort: 'medium' } },
}
// Only the offline gallery has simulated assignments. Keep its measured
// totals identical across charts and attribute retries to the original group.
function exampleAssignment(row: SessionMetric, index: number) {
  const profile = row.factoryProfile
  if (!profile) return
  const role =
    profile.name === 'quality'
      ? 'intake'
      : profile.name === 'balanced'
        ? 'coding'
        : profile.name === 'custom'
          ? 'review'
          : undefined
  if (!role) return
  const receipts = row.usage.filter((u) => u.role === role)
  const first = receipts[0]
  if (!first) return
  const route =
    role === 'review' ? { from: astra, to: { model: 'gpt-5.6-luna', effort: 'high' } } : exampleRollout.route
  const original = first.model === astra.model && first.effort === 'high'
  const switched = first.model === route.to.model && first.effort === route.to.effort
  if (!original && !switched) return
  const unavailable = original && index % 7 === 0
  const selected = switched || unavailable
  const retry = receipts.find(
    (u) => u.visit !== first.visit && u.model === astra.model && u.effort === 'high',
  )
  if (unavailable && first.visit != null) row.turns[first.visit].routingReason = 'modelUnavailable'
  else if (selected && retry?.visit != null) row.turns[retry.visit].routingReason = 'repair'
  profile.assignments = {
    [role]: { route, selected, share: role === 'review' ? 25 : 50, rolloutId: 'sample-' + role },
  }
}

// Fixed per-session stream keeps every view consistent when filters change.
function sampleStream(seed: number) {
  let state = Math.imul(seed + 1, 0x9e3779b1) >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

// Offline gallery data. No workspace records enter this generator.
export function exampleMetrics(now: number, examples: Run[]): SessionMetric[] {
  // Cover both the 90-day window and its comparison period.
  return Array.from({ length: 360 }, (_, i) => {
    const saved = examples[i]
    const random = sampleStream(i)
    const size = 0.52 + random() ** 2 * 1.32
    const surge = i < 28 && i > 5
    const stall = random() < 0.07 ? 1.8 + random() * 1.5 : 1
    const created = saved?.created ?? now - Math.round((i * 739 + random() * 1250) * 60000)
    const stage =
      saved?.stage ??
      (i % 23 === 9 ? 'specReview' : i % 11 === 0 ? 'failed' : i % 7 === 0 ? 'review' : 'approved')
    const auto = i % 3 !== 0
    const queueMs = Math.round(random() ** 2 * 190000)
    let started = created + queueMs
    const repair = i % 4 === 2
    // Rotate the starting profile after each eight-session repair cycle so every
    // profile sees both Testing and Review repairs without changing overall totals.
    const profile = names[(i + Math.floor(i / 8)) % names.length]
    const waitMs = Math.round(15000 + random() ** 3 * 550000)
    const turns: SessionMetric['turns'] = []
    const usage: SessionMetric['usage'] = []
    const luna = auto && i % 5 === 1
    const elapsed = [3, (auto ? 9 : 14) * (luna ? 0.72 : 1) * (surge ? 1.45 : 1), 2, 4, 0.1]
    function add(index: number, attempt: number) {
      const role = roles[index]
      // Include both fully automated runs and runs with model-assisted checks or PR drafts.
      const automated = (index === 2 || index === 4) && i % 4 === 0
      const visit = turns.length
      const failed =
        (repair && !attempt && index === (i % 8 === 2 ? 2 : 3)) || (stage === 'failed' && index === 2)
      turns.push({
        role,
        started,
        attempt,
        automated,
        elapsedMs: Math.round(
          (index === 4 && !automated ? 1 : elapsed[index]) *
            60000 *
            size *
            (0.72 + random() * 0.56) *
            (index === 1 ? stall : 1) *
            (attempt ? 0.68 : 1),
        ),
        passed: index === 2 || index === 3 ? !failed : null,
        recording: index === 2 && i % 2 === 0 ? !failed : null,
      })
      const turn = turns[visit]
      if (index === 0 && i % 3 === 1) turn.intakeStepsAvoided = i % 2 ? 1 : 3
      if (index === 2) {
        const elapsed = turn.elapsedMs!
        const command = (
          id: string,
          share: number,
          setup: number,
          warm: boolean | null,
          coveredBy: string | null = null,
        ) => ({
          id,
          elapsedMs: Math.round(elapsed * share),
          setupMs: Math.round(elapsed * setup),
          dependenciesCached: warm,
          passed: !failed || id !== 'npm',
          regression: attempt > 0 && id === 'npm',
          coveredBy,
        })
        turn.checks = [command('npm', 0.51, 0.09, !!attempt)]
        if (!failed)
          turn.checks.push(
            command('build', 0.37, 0.03, true),
            command('typecheck', 0, 0, null, 'build'),
            i % 3 ? command('design', 0, 0, null, 'npm') : command('design', 0.08, 0.02, true),
          )
      }
      started += turns[visit].elapsedMs!
      if (automated) return
      const tokens = Math.floor(
        [73000, 460000, 42000, 160000, 16000][index] *
          size *
          (0.85 + random() * 0.6) *
          (auto ? 1 : 1.4) *
          (luna ? 0.67 : 1) *
          (attempt ? 0.7 : 1) *
          (i < 170 ? 1.25 : 1),
      )
      const cached = Math.floor(tokens * (0.72 + 0.12 * Math.sin(i * 0.23) + (index === 1 ? 0.07 : 0)))
      const output = Math.floor(tokens * 0.03)
      usage.push({
        role,
        visit,
        model: luna ? 'gpt-5.6-luna' : 'gpt-6.3-astra',
        auto,
        tokens,
        complete: true,
        effort: auto && (index === 0 || (index === 1 && i % 2 === 0 && !attempt)) ? 'medium' : 'high',
        breakdown: { cached, uncached: tokens - cached - output, output },
      })
    }
    const last = stage === 'approved' ? 4 : stage === 'review' ? 3 : stage === 'failed' ? 2 : 0
    const fix = repair && last >= 3
    for (let j = 0; j <= (fix ? (i % 8 === 2 ? 2 : 3) : last); j++) add(j, 0)
    if (fix) for (let j = 1; j <= last; j++) add(j, 1)
    // Fit the simulated timeline before the example clock, even for newly saved sessions.
    const end = started + waitMs + Math.round(random() * 65000)
    const shift = Math.max(0, end - now)
    for (const turn of turns) turn.started = turn.started! - shift
    const settled = end - shift
    const row: SessionMetric = {
      id: saved?.id ?? 'sample-' + i,
      created: created - shift,
      repository: 'example',
      factoryProfile: saved?.factoryProfile ?? resolveProfile(undefined, '', profile),
      label: 'search',
      stage,
      check: 'auto',
      specKit: true,
      timing: { queueMs, waitMs, settled },
      turns,
      usage,
      repairs: fix ? [i % 8 === 2 ? 'checking' : 'verifying'] : [],
      deliveredAt: stage === 'approved' ? settled : null,
      pr: stage === 'approved' && !saved ? 500 - i : null,
    }
    if (!saved) exampleAssignment(row, i)
    return row
  })
}
