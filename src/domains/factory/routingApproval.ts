import { modelRecommendations, type Recommendation } from './modelRecommendations.ts'
import { sameTurn, stageModel } from './stageModels.ts'
import type { FactoryProfile } from './factoryProfiles.ts'
import type { AgentRole, Board, Run } from './model.ts'
import type { SessionMetric } from './metrics.ts'

export type Share = 25 | 50 | 100
export type RoutingRule = {
  rolloutId?: string
  role: AgentRole
  repository: string
  check: Run['check']
  specKit: boolean
  profile: FactoryProfile
  route: NonNullable<Recommendation['match']>['route']
  share: Share
}
export type Assignment = Required<Pick<RoutingRule, 'rolloutId' | 'route' | 'share'>> & { selected: boolean }
export function scopeKey(r: RoutingRule) {
  return JSON.stringify([r.repository, r.profile, r.role, r.check, r.specKit])
}
function supported(choice: RoutingRule['route']['from']) {
  return (
    /^gpt-[a-z0-9._-]{1,96}$/i.test(choice.model) &&
    ['minimal', 'low', 'medium', 'high', 'xhigh'].includes(choice.effort)
  )
}
export function matchesSettings(rule: RoutingRule, board: Board) {
  const choice = (role: AgentRole) => stageModel(board.factoryProfiles, rule.profile, role, board.profiles)
  const current = choice(rule.role)
  if ((rule.role === 'coding' || rule.role === 'testing') && sameTurn(choice('coding'), choice('testing')))
    return false
  return (!current.provider || current.provider === 'codex') && sameTurn(current, rule.route.from)
}

// Recheck the original pair inside each individual scope. Aggregate savings
// cannot authorize a smaller cohort that lost quality or exceeded the time limit.
export function approvalOptions(items: Recommendation[], board: Board, active: RoutingRule[], share: Share) {
  const existing = new Set(active.map(scopeKey))
  return items.flatMap((item) => {
    const { match, role, reason } = item
    if (reason || !match || role === 'delivery' || !supported(match.route.from) || !supported(match.route.to))
      return []
    const groups = new Map<string, SessionMetric[]>()
    for (const row of match.rows) {
      const key = JSON.stringify([row.repository, row.factoryProfile?.name, row.check, row.specKit])
      const cohort = groups.get(key) ?? []
      cohort.push(row)
      groups.set(key, cohort)
    }
    return Array.from(groups.values()).flatMap((rows) => {
      const row = rows[0]
      if (!row.factoryProfile || !row.check || row.specKit == null) return []
      const rule: RoutingRule = {
        role,
        repository: row.repository,
        profile: row.factoryProfile.name,
        check: row.check,
        specKit: row.specKit,
        route: match.route,
        share,
      }
      if (existing.has(scopeKey(rule)) || !matchesSettings(rule, board)) return []
      const [comparison] = modelRecommendations(rows, role)
      if (
        comparison.reason ||
        !comparison.match ||
        !sameTurn(comparison.match.route.from, rule.route.from) ||
        !sameTurn(comparison.match.route.to, rule.route.to)
      )
        return []
      return [{ rule, comparison, label: row.label }]
    })
  })
}
