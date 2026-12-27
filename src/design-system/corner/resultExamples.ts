import { parseResponse } from '../replies/response.ts'
import type { AgentChartType } from '../replies/chart.ts'

export const previewResults = 'Show structured results and example tool activity.'
export const previewCharts = 'Show every chart type.'
const patch = '@@ -1,1 +1,1 @@\n-const batch = 50000\n+const batch = 10000'
const files = [{ path: 'export.ts', content: 'const batch = 10000', language: 'typescript' }]

export function exampleResponse() {
  return parseResponse({
    messages: [
      {
        id: 'start',
        text: '**Example export review** · Simulated tool activity for [export.ts](export.ts#L1)',
        status: 'complete',
      },
    ],
    tools: [
      {
        id: 'analysis',
        name: 'Inspect example',
        arguments: '{"rows":50000}',
        result: '14 seconds',
        status: 'completed',
      },
      {
        id: 'change',
        name: 'edit_file',
        arguments: JSON.stringify({ dryRun: true, changes: [{ path: 'export.ts', diff: patch }] }),
        status: 'completed',
      },
    ],
    components: [
      {
        id: 'durations',
        type: 'data_table',
        title: 'Export performance',
        columns: ['Rows', 'Seconds'],
        rows: [
          [10000, 2],
          [50000, 14],
          [20000, 5],
        ],
      },
      {
        id: 'outcome',
        type: 'card',
        title: 'Recommendation',
        body: 'Queue **large exports** in the background.',
      },
      {
        id: 'edit',
        type: 'document_edit',
        title: 'Update the runbook',
        original: 'Run the export.',
        replacement: 'Queue the export and verify the row count.',
      },
      {
        id: 'basic',
        type: 'table',
        title: 'Review checklist',
        columns: ['Check', 'Owner'],
        rows: [['Row count', 'Data team']],
      },
      {
        id: 'risk',
        type: 'alert',
        level: 'warning',
        title: 'Check the output',
        body: 'Verify the last row before sharing.',
      },
      {
        id: 'options',
        type: 'carousel',
        title: 'Options',
        cards: [
          { id: 'short', title: 'Split', body: 'Export in batches.' },
          { id: 'long', title: 'Queue', body: 'Run in background.' },
        ],
      },
    ],
    items: [
      { type: 'message', id: 'start' },
      { type: 'tool', id: 'analysis' },
      { type: 'tool', id: 'change' },
      { type: 'component', id: 'durations' },
    ],
    outputs: {
      files,
      changes: [{ path: files[0].path, patch }],
      views: [
        {
          type: 'html',
          key: 'demo',
          name: 'Sample report',
          content: '<h2>Export complete</h2><p>10,000 rows</p>',
        },
      ],
    },
    metadata: { next_input: 'Show an export chart.' },
  })
}
const types: AgentChartType[] = [
  'bar',
  'line',
  'area',
  'scatter',
  'difference',
  'funnel',
  'pie',
  'donut',
  'segmented',
  'waffle',
  'treemap',
]
export function chartExamples() {
  return parseResponse({
    messages: [],
    tools: [],
    components: types.map((chartType) => {
      const title = chartType[0].toUpperCase() + chartType.slice(1)
      const series = [{ dataKey: 'first', label: 'Before' }]
      if (chartType === 'difference' || chartType === 'bar')
        series.push({ dataKey: 'second', label: 'After' })
      const data = [
        { week: 1, first: 42, second: 54 },
        { week: 2, first: 33, second: 46 },
        { week: 3, first: 25, second: 20 },
      ]
      return {
        id: chartType,
        type: 'client_defined_widget',
        title,
        data: {
          language: 'recharts-json',
          widget_type: 'charts_widget_v2',
          content: { version: 1, meta: { title }, chartType, xKey: 'week', data, series },
        },
      }
    }),
  })
}
