import { draftItem, type RecordItem } from '../../workspace.ts'
import { moveDay } from '../../design-system/dates.ts'
import { presets } from '../insights/presets.ts'

// Illustrative readings only for the opt-in example preview. Never write them to the workspace.
const examples: [string, string, number, number[]][] = [
  ['Cycle time', 'platform', 4, [5.6, 5.2, 5.1, 4.5, 4.8, 4.4, 4.6, 4.1, 3.9, 4, 3.7, 3.2]],
  ['Lead time', 'migrate', 5, [7.1, 6.4, 6.7, 6, 6.3, 5.9, 6.4, 5.6, 5.1, 5.5, 5, 4.8]],
  ['Deployment frequency', 'mobile', 4, [2.2, 3, 2.5, 3.1, 3.8, 3.4, 4.5, 4.1, 3.8, 4.4, 4.6, 4.8]],
  ['Change failure rate', 'migrate', 5, [7.8, 7.5, 6.1, 6.4, 5.5, 6.2, 5.7, 4.2, 4.9, 4.3, 3.9, 4.2]],
  ['Defect rate', 'mobile', 3, [2.6, 3.2, 2.8, 3, 3.1, 3.3, 2.9, 3.2, 3.6, 3.3, 3.4, 3.8]],
  ['Recovery time', 'platform', 45, [63, 54, 57, 48, 53, 46, 51, 43, 39, 48, 45, 42]],
]
export function sampleMetrics(items: RecordItem[], today: string) {
  const rows: RecordItem[] = []
  for (const [title, projectId, goal, values] of examples) {
    const id = 'example-' + title.toLowerCase().replaceAll(' ', '-')
    if (
      items.some((r) => r.id === id || (r.kind === 'metric' && r.title.toLowerCase() === title.toLowerCase()))
    )
      continue
    const project = items.find((r) => r.kind === 'project' && r.id === projectId)
    const template = presets.find((p) => p.value === title)!
    const offsets = [-34, -28, -24, -21, -18, -14, -10, -7, -5, -3, -1, 0]
    const history = values.map((value, i) => ({ value, date: moveDay(today, offsets[i]) }))
    rows.push({
      ...draftItem('metric', false, project?.id ?? ''),
      ...template.fields,
      id,
      goal,
      history,
      value: values.at(-1),
    })
  }
  return rows
}
