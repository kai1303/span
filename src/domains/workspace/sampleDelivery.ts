import { draftItem, type RecordItem } from '../../workspace.ts'

export function sampleDelivery(today: string, items: RecordItem[]) {
  const now = +new Date(today + 'T09:40')
  const ids = ['ic-search-api', 'ic-query-latency', 'ic-query-release', 'ic-query-plan']
  if (items.some((r) => ids.includes(r.id))) throw Error('This example is already loaded.')
  const projectId = items.find((r) => r.kind === 'project' && r.id === 'search')?.id ?? ''
  const rows: RecordItem[] = [
    {
      ...draftItem('service'),
      id: ids[0],
      title: 'Query API',
      service: { teamName: 'Search', tier: 'Standard', repository: 'https://github.com/span-example/search' },
    },
    {
      ...draftItem('issue'),
      id: ids[1],
      projectId,
      title: 'Reduce query latency',
      status: 'In Progress',
      labels: ['span-example/search#470', 'span-example/search#482'],
      checkpoint: {
        at: now - 3600000,
        note: 'Compare the failing search test with the production baseline.',
      },
    },
    {
      ...draftItem('deployment'),
      id: ids[2],
      title: 'Query instrumentation',
      deployment: {
        at: now - 15 * 3600000,
        environment: 'Production',
        outcome: 'Deployed',
        revision: 'bc21ada',
        serviceId: ids[0],
      },
    },
    {
      ...draftItem('document'),
      id: ids[3],
      title: 'Query performance baseline',
      projectId,
      sourceId: ids[1],
      body: 'Compare the same search dataset before and after the index change.',
    },
  ]
  return rows
}
