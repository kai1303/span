import type { AgentRole, Run } from './model.ts'

export type Invocation = {
  role: AgentRole
  model?: string | null
  auto?: boolean | null
  breakdown?: { cached: number; uncached: number; output: number } | null
  visit?: number | null
  thread: string
  turn: string
  effort?: string | null
  tokens?: number | null
  complete?: boolean
}

type Count = { tokens: number; known: number; missing: boolean; effort?: string }

function recordEffort(count: Count, value?: string | null) {
  if (!value || value === 'auto' || !/^[a-z_]{1,32}$/.test(value)) {
    count.effort ??= 'Effort unavailable'
    return
  }
  const effort = value === 'xhigh' ? 'Extra high' : value.charAt(0).toUpperCase() + value.slice(1)
  if (!count.effort || count.effort === 'Effort unavailable') count.effort = effort
  else if (count.effort !== effort) count.effort = 'Mixed'
}
const empty = (): Count => ({ tokens: 0, known: 0, missing: false })

function label(count: Count) {
  if (!count.known || !Number.isSafeInteger(count.tokens)) return 'Unavailable'
  return count.tokens.toLocaleString('en-US') + (count.missing ? ' partial' : '')
}

function aggregate(run: Pick<Run, 'turns' | 'usage'>) {
  const counts: Record<AgentRole, Count> = {
    intake: empty(),
    coding: empty(),
    testing: empty(),
    review: empty(),
    delivery: empty(),
  }
  const covered = new Set<number>()
  const seen = new Map<string, Invocation>()
  for (const entry of run.usage ?? []) {
    const { role, thread, turn, tokens, visit } = entry
    const count = counts[role]
    recordEffort(count, entry.effort)
    if (!thread || !turn) {
      count.missing = true
      continue
    }
    if (visit != null && run.turns?.[visit]?.role === role) covered.add(visit)
    const key = JSON.stringify([thread, turn])
    const prior = seen.get(key)
    if (prior) {
      if (prior.role !== role || prior.tokens !== tokens) {
        // Conflicting receipts invalidate the contribution, not the rest of the run.
        const owner = counts[prior.role]
        if (prior.tokens != null && Number.isSafeInteger(prior.tokens) && prior.tokens >= 0) {
          owner.tokens -= prior.tokens
          owner.known--
        }
        owner.missing = count.missing = true
        seen.set(key, { ...prior, tokens: null })
      }
      if (
        prior.complete === false ||
        entry.complete === false ||
        prior.breakdown?.cached !== entry.breakdown?.cached ||
        prior.breakdown?.uncached !== entry.breakdown?.uncached ||
        prior.breakdown?.output !== entry.breakdown?.output
      ) {
        seen.set(key, { ...seen.get(key)!, breakdown: null })
      }
      continue
    }
    seen.set(key, entry)
    if (tokens == null || !Number.isSafeInteger(tokens) || tokens < 0) {
      count.missing = true
    } else {
      count.tokens += tokens
      count.known++
      if (entry.complete === false) count.missing = true
    }
  }
  // Old visit snapshots are cumulative and cannot establish any turn's cost.
  run.turns?.forEach(({ role, automated, implementationVisit }, index) => {
    if (covered.has(index) || implementationVisit != null) return
    if (automated) {
      counts[role].known++
      counts[role].effort ??= 'Automated'
    } else {
      counts[role].missing = true
      recordEffort(counts[role])
    }
  })
  const total = empty()
  for (const stage of Object.values(counts)) {
    total.tokens += stage.tokens
    total.known += stage.known
    total.missing ||= stage.missing
  }
  return { counts, total, seen }
}

export function measuredRunTokens(run: Pick<Run, 'turns' | 'usage'>) {
  const { total } = aggregate(run)
  return total.known && !total.missing && Number.isSafeInteger(total.tokens) ? total.tokens : null
}

export function usageSummary(run: Pick<Run, 'turns' | 'usage'>) {
  const { counts, total } = aggregate(run)
  return {
    intake: label(counts.intake),
    coding: label(counts.coding),
    testing: !counts.testing.known && !counts.testing.missing &&
      run.turns?.some((v) => v.role === 'testing' && v.implementationVisit != null)
      ? 'Included in Coding' : label(counts.testing),
    review: label(counts.review),
    delivery: label(counts.delivery),
    run: label(total),
    efforts: {
      intake: counts.intake.effort,
      coding: counts.coding.effort,
      testing: counts.testing.effort,
      review: counts.review.effort,
      delivery: counts.delivery.effort,
    },
  }
}

export function uniqueReceipts(run: Pick<Run, 'turns' | 'usage'>) {
  return [...aggregate(run).seen.values()]
}
