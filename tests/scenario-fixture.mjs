import { deliverySample } from './forecast-fixture.mjs'
import { item } from './graph-retrieval-fixture.mjs'
import { moveDay } from '../src/design-system/dates.ts'

export function scenarioSample(today) {
  const day = (n) => moveDay(today, n)
  const tasks = deliverySample(today)
  Object.assign(tasks[5], { start: day(-2), target: day(5) })
  return [
    ...tasks,
    item('issue', 'backlog', 'Extra review', { projectId: 'rollout' }),
    item('project', 'ledger', 'Ledger upgrade', { target: day(18), status: 'In Progress' }),
    item('project', 'store', 'Store launch', { target: day(11), status: 'In Progress' }),
    item('risk', 'depends', 'Waiting on checkout', {
      projectId: 'store',
      sourceId: 'rollout',
      status: 'In Progress',
      category: 'Dependency',
    }),
    item('commitment', 'guide', 'Publish guide', { projectId: 'store', target: day(12) }),
  ]
}
