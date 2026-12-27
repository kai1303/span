import type { RecordItem } from '../workspace.ts'

export function linkedCount(id: string, items: RecordItem[]) {
  return items.filter(
    (row) =>
      row.id !== id &&
      (row.projectId === id ||
        row.owner === id ||
        row.objectiveId === id ||
        row.sourceId === id ||
        row.people?.includes(id)),
  ).length
}
