import { ratio, type SessionMetric } from './metrics.ts'

export type CommandMetric = {
  id: string
  elapsedMs: number
  passed: boolean
  setupMs: number
  dependenciesCached: boolean | null
  regression: boolean
  coveredBy: string | null
}

const names = new Map([
  ['npm', 'npm test'],
  ['node', 'Node tests'],
  ['design', 'Design tests'],
  ['typecheck', 'TypeScript'],
  ['build', 'Build'],
  ['cargo', 'Cargo tests'],
  ['backend', 'Backend tests'],
])

const total = (items: number[]) => items.reduce((a, b) => a + b, 0)
const unique = (rows: SessionMetric[]) => [...new Set(rows)]
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0

// Report command work separately from wall time. A combined command has one
// duration, even when it satisfies two entries in the required checklist.
export function executionMetrics(rows: SessionMetric[]) {
  const checks = rows.flatMap((row) =>
    row.turns.flatMap((turn) => {
      if (turn.role !== 'testing' || turn.discussion || turn.testPlan) return []
      return (turn.checks ?? [])
        .filter((c) => names.has(c.id) && valid(c.elapsedMs) && valid(c.setupMs))
        .map((check) => ({ row, check }))
    }),
  )
  const revisions = rows.flatMap((row) =>
    row.turns.flatMap((t) =>
      t.role === 'intake' &&
      !t.discussion &&
      t.elapsedMs != null &&
      t.intakeStepsAvoided != null &&
      valid(t.intakeStepsAvoided)
        ? [{ row, avoided: t.intakeStepsAvoided }]
        : [],
    ),
  )
  const commands = checks.filter(({ check }) => !check.coveredBy)
  const covered = checks.filter(({ check }) => check.coveredBy && check.passed)
  const installs = commands.filter(({ check }) => check.dependenciesCached != null)
  const probes = commands.filter(({ check }) => check.regression)
  const warmed = installs.filter(({ check }) => check.dependenciesCached)
  const passed = probes.filter(({ check }) => check.passed)
  const breakdown = Array.from(names, ([id, name]) => {
    const own = commands.filter(({ check }) => check.id === id)
    const shared = covered.filter(({ check }) => check.id === id)
    return {
      name,
      count: own.length,
      covered: shared.length,
      sources: uniqueNames(shared.map(({ check }) => names.get(check.coveredBy!) ?? '')),
      work: total(own.map(({ check }) => check.elapsedMs)),
      setup: total(own.map(({ check }) => check.setupMs)),
      rows: unique([...own, ...shared].map((x) => x.row)),
    }
  })
    .filter((item) => item.rows.length)
    .sort((a, b) => b.work - a.work)
  return {
    breakdown,
    measured: unique(checks.map((x) => x.row)).length,
    commands: commands.length,
    covered: checks.length ? covered.length : null,
    setupMs: total(breakdown.map((item) => item.setup)),
    workMs: total(breakdown.map((item) => item.work)),
    installs: installs.length,
    hits: warmed.length,
    hitRate: ratio(warmed.length, installs.length),
    cacheRows: unique(installs.map((x) => x.row)),
    probes: probes.length,
    passed: passed.length,
    probeRows: unique(probes.map((x) => x.row)),
    avoided: revisions.length ? total(revisions.map((r) => r.avoided)) : null,
    revisions: revisions.length,
    revisionRows: unique(revisions.map((r) => r.row)),
  }
}

const uniqueNames = (values: string[]) => [...new Set(values)].filter(Boolean).join(' / ')
