import { draftItem, emptyWorkspace, type RecordItem, type Kind } from '../../workspace.ts'
import { dateKey, moveDay, parseDay } from '../../design-system/dates.ts'

export function contributorExample() {
  const today = dateKey(new Date())
  const when = (days: number) => moveDay(today, days)
  const items: RecordItem[] = []
  function add(id: string, kind: Kind, title: string, fields: Partial<RecordItem>) {
    items.push({ ...draftItem(kind), id, title, updated: Date.now(), status: 'In Progress', ...fields })
  }
  add('search', 'project', 'Search performance', { start: when(-9), target: when(5) })
  add('export', 'project', 'CSV export', { start: when(-3), target: when(9) })
  add('stand', 'meeting', 'Daily standup', { start: today, time: '09:00', minutes: 15, status: 'Planned' })
  add('pair', 'meeting', 'Pair on query plans', {
    projectId: 'search',
    start: today,
    time: '10:00',
    minutes: 45,
    status: 'Planned',
  })
  add('demo', 'meeting', 'Export demo', {
    projectId: 'export',
    start: today,
    time: '15:00',
    minutes: 30,
    status: 'Planned',
  })
  add('trace', 'issue', 'Trace slow searches', {
    projectId: 'search',
    labels: ['span-example/search#482'],
    target: when(-1),
    minutes: 45,
  })
  add('index', 'issue', 'Benchmark the new index', { projectId: 'search', target: today, minutes: 60 })
  add('test', 'issue', 'Add export tests for large files', {
    projectId: 'export',
    target: when(1),
    status: 'Backlog',
    minutes: 90,
  })
  add('docs', 'issue', 'Document CSV column names', { projectId: 'export', status: 'Backlog', minutes: 30 })
  add('timing', 'issue', 'Add query timing logs', {
    labels: ['Maintenance'],
    projectId: 'search',
    status: 'Completed',
    completedAt: +parseDay(when(-1)),
  })
  add('spec', 'issue', 'Confirm export format', {
    labels: ['Feature'],
    projectId: 'export',
    status: 'Completed',
    completedAt: +parseDay(when(-2)),
  })
  add('access', 'issue', 'Ask Maya for the staging dataset', {
    projectId: 'search',
    labels: ['Waiting on'],
    target: when(1),
    status: 'Planned',
  })
  add('results', 'commitment', 'Share benchmark results', { projectId: 'search', target: today })
  add('load', 'risk', 'Staging data is smaller than production', {
    projectId: 'search',
    category: 'Risk',
    health: 'High',
  })
  return { ...emptyWorkspace, items }
}
