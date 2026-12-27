import { exampleSkills } from './sampleSkills.ts'
import { draftItem, emptyWorkspace, type RecordItem, type Kind } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'
import { sampleOperations } from '../operations/sample.ts'
import { sampleWork } from './sampleWork.ts'

export function exampleData() {
  const today = dateKey(new Date())
  const when = (n: number) => moveDay(today, n)
  const items: RecordItem[] = []
  function add(id: string, kind: Kind, title: string, fields: Partial<RecordItem> = {}) {
    items.push({ ...draftItem(kind), id, title, updated: Date.now(), status: 'In Progress', ...fields })
  }
  add('maya', 'person', 'Maya Chen', {
    role: 'Senior engineer',
    cadence: 'Weekly',
    daysOff: [{ start: when(3), end: when(4) }],
  })
  add('leo', 'person', 'Leo Tran', {
    role: 'Engineering lead',
    cadence: 'Weekly',
    skillReviews: exampleSkills(today),
  })
  add('aria', 'stakeholder', 'Aria Park', {
    role: 'Product lead',
    power: 'High',
    interest: 'High',
    communication: 'Weekly launch update',
  })
  add('payments', 'objective', 'Reduce checkout failures', {
    resultTitle: 'Checkout failure rate',
    baseline: 3,
    value: 2.1,
    goal: 1,
    unit: '%',
    start: when(-48),
    target: when(40),
  })
  add('migrate', 'project', 'Payment migration', {
    owner: 'leo',
    people: ['aria', 'maya'],
    objectiveId: 'payments',
    start: when(-20),
    target: when(10),
    body: 'Move payment processing to the new provider in stages.',
  })
  add('platform', 'project', 'Platform reliability', { owner: 'maya', start: when(-12), target: when(26) })
  add('processor', 'risk', 'Provider certification pending', {
    health: 'High',
    category: 'Dependency',
    projectId: 'migrate',
    owner: 'leo',
    target: when(2),
    body: 'Confirm the certification window with the provider.',
  })
  add('rollout', 'decision', 'Approve the staged rollout', {
    owner: 'aria',
    target: today,
    projectId: 'migrate',
    body: 'Start with 5% of checkout traffic and watch payment failures.',
  })
  add('update', 'commitment', 'Send the launch forecast to Product', {
    people: ['aria'],
    projectId: 'migrate',
    target: when(-1),
  })
  add('review', 'issue', 'Review API proposal', { projectId: 'migrate', minutes: 60, target: today })
  add('brief', 'issue', 'Write planning brief', { minutes: 90, target: when(1) })
  add('tests', 'issue', 'Complete rollback test', {
    status: 'Completed',
    projectId: 'migrate',
    completedAt: Date.now(),
  })
  add('oncall', 'issue', 'Update on-call guide', { projectId: 'platform', minutes: 30, target: when(3) })
  add('mentoring', 'growth', 'Lead a production readiness review', {
    people: ['maya'],
    target: when(14),
    body: 'Discuss rollout ownership in the next 1:1.',
  })
  for (const [id, time, minutes, title, category, people] of [
    ['stand', '09:00', 30, 'Team sync', 'Team meeting', ['leo', 'maya']],
    ['api', '10:00', 30, 'API review', 'Review', ['leo']],
    ['one', '11:00', 45, '1:1 with Maya', '1:1', ['maya']],
    ['release', '11:30', 30, 'Release review', 'Review', ['aria']],
    ['product', '13:00', 60, 'Product review', 'Review', ['aria']],
    ['hiring', '16:00', 30, 'Hiring sync', 'Team meeting', ['leo']],
  ] as const)
    add(id, 'meeting', title, {
      start: today,
      time,
      minutes,
      category,
      people: [...people],
      status: 'Planned',
      projectId: id === 'release' ? 'migrate' : '',
    })
  add('availability', 'metric', 'Payment success', {
    category: 'Guardrail',
    value: 97.9,
    unit: '%',
    goal: 99,
    projectId: 'migrate',
    objectiveId: 'payments',
    history: [
      { date: when(-7), value: 97 },
      { date: today, value: 97.9 },
    ],
  })
  add('pulse', 'pulse', 'On-call rotation', {
    value: 3,
    category: 'Workload',
    start: today,
    body: 'Two engineers covered the last three weekends.',
  })
  add('reliability', 'strategy', 'Automate payment failover', {
    objectiveId: 'payments',
    baseline: 20000,
    value: 48000,
    unit: 'USD',
    target: when(36),
  })
  add('infra', 'budget', 'Platform infrastructure', {
    category: 'Spend',
    value: 28500,
    goal: 40000,
    unit: 'USD',
  })
  items.push(...sampleWork(today))
  items.push(...sampleOperations(today, items))
  return { ...emptyWorkspace, items }
}
