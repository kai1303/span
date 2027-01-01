import test from 'node:test'
import assert from 'node:assert/strict'
import { usageSummary, measuredRunTokens } from '../src/domains/factory/usage.ts'
import { usage } from '../src/domains/factory/metrics.ts'
import { stageFlow } from '../src/domains/factory/stageFlow.ts'
import { modelTraffic } from '../src/domains/factory/modelTraffic.ts'

test('a repair and retest in one implementation turn retain one receipt and four visit clocks', () => {
  const turns = ['coding', 'testing', 'coding', 'testing', 'review'].map((role, index) => ({
    role,
    attempt: index >= 2 ? 1 : 0,
    elapsedMs: 10 + index,
    implementationVisit: index > 0 && index < 4 ? 0 : undefined,
  }))
  const row = {
    stage: 'review',
    repairs: ['checking'],
    turns,
    usage: [
      {
        role: 'coding',
        visit: 0,
        thread: 'implementation',
        turn: 'a',
        tokens: 300,
        complete: true,
        model: 'gpt-6.3-astra',
        effort: 'high',
      },
      {
        role: 'review',
        visit: 4,
        thread: 'review',
        turn: 'b',
        tokens: 25,
        complete: true,
        model: 'reviewer',
      },
    ],
  }
  const flow = stageFlow([row])
  assert.equal(flow.handoffs, 1)
  assert.equal(flow.returns, 1)
  assert.equal(flow.stages.reduce((n, stage) => n + stage.unattributed, 0), 0)
  const checks = flow.edges.find((edge) => edge.to === 'testing')
  assert.equal(checks.reasons.get('Same turn · Run checks'), 2)
  assert.equal(usage([row]).complete, 325)
  assert.equal(measuredRunTokens(row), 325)
  assert.equal(usageSummary(row).testing, 'Included in Coding')
  assert.equal(usage([row], 'testing').value, null)
  assert.equal(modelTraffic([row], 'Calls').routes.length, 2)
  const time = modelTraffic([row], 'Time')
  assert.equal(time.missing, 0)
  assert.equal(
    time.routes.reduce((sum, r) => sum + r.weight, 0),
    60,
  )
  assert.equal(time.routes.filter((r) => r.steps[0] === 'Testing').length, 2)
  row.usage[0].complete = false
  assert.equal(usage([row]).complete, null)
  assert.equal(measuredRunTokens(row), null)
})
