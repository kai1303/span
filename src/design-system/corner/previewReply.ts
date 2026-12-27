import { previewCharts, previewResults, chartExamples, exampleResponse } from './resultExamples'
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

export const previewFailure = 'Preview a failed response.'
export const previewReply: AskAgent = async function* ({ signal, question, onResponse, toolFiles }) {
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
