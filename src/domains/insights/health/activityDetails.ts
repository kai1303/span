import type { RecordItem } from '../../../workspace.ts'
import { pulseName } from '../overviewData.ts'
import { dimension } from './model.ts'

// Only project the public label, time and rating into the chart. Never include note bodies.
export function activityDetails(rows: RecordItem[], date: string) {
  return rows
    .filter((r) => r.start === date)
    .map((r) => ({
      item: r,
      label: r.kind === 'pulse' ? pulseName(dimension(r)) : r.title,
      value: r.kind === 'pulse' ? r.value + ' / 5' : r.time,
      caption: r.kind === 'pulse' ? r.title : 'Completed 1:1',
    }))
}
