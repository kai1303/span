// The local Rust worker supplies one snapshot on stdin. No API, browser or model is needed.
import { observeDelivery } from '../src/domains/delivery/calibration.ts'
import { visibleKnowledge } from '../src/domains/workspace/knowledgeMap.ts'
import { readFileSync } from 'node:fs'
import { matchActions, outcomes } from '../src/domains/workspace/actionOutcomes.ts'

import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { followupId, followupKey } from '../src/domains/workspace/recommendations.ts'

const { items, history, graph, changes, today, now, observations } = JSON.parse(readFileSync(0, 'utf8'))
const learned = await observeDelivery(visibleKnowledge(items), today, now, observations)
const briefing = dailyBriefing(items, today, graph.timeline, changes, learned.calibration).flatMap(
  (g) => g.items,
)
const checks = await matchActions(
  items,
  history,
  today,
  { claims: graph.timeline, changes, missing: [], calibration: learned.calibration },
  graph.raw,
  {
    claims: graph.actions,
    matches: new Map(),
    checkedAt: now,
    unavailable: graph.unavailable,
    timelineMissing: graph.unavailable,
  },
  briefing,
)
// Only opaque references, dates, aggregate errors and states leave the evaluator.
const results = outcomes(items, history, today, now, checks).map(({ receipt, state }) => ({
  id: receipt.id,
  field: receipt.field,
  key: receipt.key,
  state,
}))
// A follow-up and a newly exposed dependency share one reminder per finding per day.
const risks = briefing.filter(
  (s) =>
    s.category === 'Risk' &&
    s.impact &&
    (s.impact.affected.some((p) => ['project', 'service', 'commitment'].includes(p.kind)) ||
      (s.context === 'Upstream risk' && s.impact.roots.length)),
)
const riskKey = async (s) => 'Risk/' + (await followupId(followupKey(s))).slice(0, 32)
const impacts = await Promise.all(risks.map(riskKey))
const forecasts = await Promise.all(briefing.filter((s) => s.forecast).map(riskKey))
process.stdout.write(
  JSON.stringify(
    process.argv.includes('--impacts') ? { checks: results, impacts, forecasts, ...learned } : results,
  ),
)
