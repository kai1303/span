import { moveDay, parseDay } from '../src/design-system/dates.ts'
import { item } from './graph-retrieval-fixture.mjs'

export function deliverySample(today, offsets = [-14, -10, -7, -1]) {
  const projectId = 'rollout'
  return [
    item('project', projectId, 'Checkout migration', { status: 'In Progress', target: moveDay(today, 6) }),
    ...offsets.map((day, i) =>
      item('issue', 'done' + i, 'Shipped ' + i, {
        projectId,
        status: 'Completed',
        completedAt: parseDay(moveDay(today, day)).getTime(),
      }),
    ),
    ...Array.from({ length: 4 }, (_, i) =>
      item('issue', 'work' + i, 'Migration batch ' + (i + 1), { projectId, status: 'Planned' }),
    ),
  ]
}
