import type { RecordItem } from '../workspace.ts'

export function identifier(item: RecordItem) {
  const prefix = item.kind === 'issue' ? 'task' : item.kind
  return (prefix + '-' + item.id.slice(0, 8)).toUpperCase()
}
