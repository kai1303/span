import { recordGlyphs } from '../workspaceGlyphs'
import type { AgentEntity } from '../replies/AgentEntityCard'
import { previewCharts, previewResults, chartExamples, exampleResponse } from './resultExamples'
import type { AgentTool } from '../replies/response'
import type { AskAgent } from './agent'
const sample = [
  '**Large exports time out** above 50,000 rows in this example.',
  '> [!WARNING]\n> Check the exported row count before sharing a report.',
  '| Rows | Duration |\n| ---: | ---: |\n| 10,000 | 2s |\n| 50,000 | 14s |',
  '```recharts-json\n' +
    JSON.stringify({
      version: 1,
      chartType: 'bar',
      meta: { title: 'Export duration' },
      valueSuffix: 's',
      xKey: 'rows',
      data: [
        { rows: '10k', seconds: 2 },
        { rows: '50k', seconds: 14 },
      ],
      series: [{ dataKey: 'seconds', label: 'Duration' }],
    }) +
    '\n```',
  '```mermaid\nflowchart LR\n  Report --> Queue --> CSV\n```',
  '> [!CAROUSEL] Next steps\n>\n> - **Split the report** Export smaller batches now.\n> - **Queue exports** Process larger reports in the background.',
]

export const previewRecords = 'What’s blocking the payment migration?'
export const previewList = 'Show the records for the payment migration.'
const records: AgentEntity[] = [
  {
    href: '#/projects/payment',
    title: 'Payment migration',
    label: 'Project · PAY-12',
    glyph: recordGlyphs.project,
    status: 'In Progress',
    tone: 'accent',
    fields: [
      ['Owner', 'Maya Chen'],
      ['Due', 'Dec 31'],
    ],
  },
  {
    href: '#/tasks/rollback',
    title: 'Verify the rollback plan',
    label: 'Task · ENG-42',
    glyph: recordGlyphs.issue,
    status: 'Blocked',
    tone: 'warning',
    fields: [
      ['Owner', 'Maya Chen'],
      ['Due', 'Dec 29'],
    ],
  },
  {
    href: '#/team/maya',
    title: 'Maya Chen',
    label: 'Team member',
    avatar: true,
    glyph: recordGlyphs.person,
    fields: [['Role', 'Platform engineer']],
  },
  {
    href: '#/documents/platform',
    title: 'Platform roadmap',
    label: 'Document',
    glyph: recordGlyphs.document,
  },
]
export const previewActivity = 'Move ENG-5 to In Progress and set its priority to High.'
const steps: AgentTool[] = [
  { id: 'search', name: 'span_search', arguments: '', status: 'completed', result: '1 matching record' },
  { id: 'read', name: 'span_get_record', arguments: '', status: 'completed', result: 'Record retrieved' },
  {
    id: 'proposal',
    name: 'span_draft_task_update',
    arguments: '',
    status: 'completed',
    result: 'Prepared for review',
  },
]
export const previewFailure = 'Preview a failed response.'
export const previewReply: AskAgent = async function* ({
  signal,
  question,
  onResponse,
  onEntities,
  toolFiles,
}) {
  if (question === previewRecords || question === previewList) {
    onEntities?.(new Map(records.map((r) => [r.href, r])))
    onResponse?.({
      messages:
        question === previewList
          ? []
          : [
              {
                id: 'summary',
                text: '[Maya Chen](#/team/maya) is waiting for staging access to [verify the rollback plan](#/tasks/rollback). This blocks [Payment migration](#/projects/payment).',
                status: 'complete',
              },
            ],
      tools: [],
      components:
        question === previewList
          ? [{ id: 'records', type: 'entities', hrefs: records.map((r) => r.href) }]
          : [],
    })
    return
  }
  if (question === previewActivity) {
    for (let i = 0; i < steps.length; i++) {
      const { id, name } = steps[i]
      onResponse?.({
        messages: [],
        components: [],
        tools: [...steps.slice(0, i), { id, name, arguments: '', status: 'running' }],
      })
      await new Promise((resolve) => setTimeout(resolve, 600))
      if (signal.aborted) return
    }
    onResponse?.({ messages: [], components: [], tools: steps })
    yield 'Prepared two changes for **ENG-5**. This preview leaves the task unchanged.'
    return
  }
  if (question === previewResults || question === previewCharts) {
    onResponse?.(question === previewResults ? exampleResponse() : chartExamples())
    return
  }
  await new Promise((resolve) => setTimeout(resolve, 1800))
  if (signal.aborted) return
  if (question === previewFailure) throw new Error('Example error. The agent could not respond.')
  if (toolFiles) {
    onResponse?.(exampleResponse())
    return
  }
  for (const block of sample) {
    await new Promise((resolve) => setTimeout(resolve, 240))
    if (signal.aborted) return
    yield block + '\n\n'
  }
}
