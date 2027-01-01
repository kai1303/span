import { dateKey } from '../../design-system/dates.ts'
import type { Dimension } from '../../design-system/viewModel.ts'
import { identifier } from '../../editor/identifier.ts'
import { names, type RecordItem, type Kind } from '../../workspace.ts'
import type { Outcome } from './actionOutcomes.ts'
import { planLabel } from './learning.ts'

export type RecordChange = {
  revision: number
  record: string | null
  at: number
  kind: Kind
  operation: 'created' | 'updated' | 'deleted'
  fields: string[]
}

export type LogEntry = {
  key: string
  at: number
  title: string
  description: string
  operation: (typeof verbs)[keyof typeof verbs] | ReturnType<typeof receiptOperation> | 'Undone'
  kind?: Kind
  row?: RecordItem
  action?: Outcome
}

export function describe({ receipt: a, row, ownerName }: Outcome, undo = false) {
  if (a.field === 'rejected') return (undo ? 'Remove rejection · ' : 'Rejected · ') + planLabel(a.after)
  if (a.field === 'scenario') return (undo ? 'Reverse plan · ' : 'Plan updated · ') + a.after
  if (a.field === 'comparison') return 'Compared connections'
  if (a.field === 'created')
    return (undo ? 'Remove ' : 'Created ') + (a.after === 'meeting' ? 'calendar entry' : 'risk')
  const label = {
    owner: 'Owner',
    status: 'Status',
    target: row?.kind === 'risk' ? 'Review date' : 'Delivery date',
    claim: 'Claim',
  }[a.field]
  const values = [
    (typeof a.before === 'string' && a.before) || (a.field === 'owner' ? 'Unassigned' : 'Not set'),
    ownerName || a.after || 'Not set',
  ]
  return label + ' · ' + (undo ? values.reverse() : values).join(' → ')
}

const verbs = { created: 'Created', updated: 'Updated', deleted: 'Deleted' } as const

function receiptOperation(field: Outcome['receipt']['field']) {
  if (field === 'rejected') return 'Rejected'
  if (field === 'comparison') return 'Compared'
  if (field === 'claim') return 'Dismissed'
  if (field === 'created') return 'Created'
  return 'Approved'
}

export function actionLog(items: RecordItem[], changes: RecordChange[], actions: Outcome[]): LogEntry[] {
  const index = new Map(items.map((item) => [item.id, item]))
  const entries: LogEntry[] = []
  const receipts = new Set<number>()
  for (const action of actions) {
    const { receipt, title, row } = action
    // A recommendation and its writes share a workspace revision. Knowledge
    // receipts have independent IDs, so they cannot identify a record write.
    if (receipt.field !== 'claim') receipts.add(receipt.id)
    const key = receipt.field + '-' + receipt.id
    const description = describe(action)
    const operation = receiptOperation(receipt.field)
    entries.push({ key, at: receipt.at, title, description, operation, kind: row?.kind, row, action })
    if (receipt.undone) {
      entries.push({
        key: 'undo-' + key,
        at: receipt.undone,
        operation: 'Undone',
        kind: row?.kind,
        title,
        description: 'Undone · ' + description,
        row,
      })
    }
  }
  for (const [i, change] of changes.entries()) {
    if (receipts.has(change.revision)) continue
    const row = change.record ? index.get(change.record) : undefined
    if (change.record && row?.kind !== change.kind) continue
    const description = verbs[change.operation] + ' ' + (names[change.kind] ?? 'record')
    entries.push({
      key: 'record-' + change.revision + '-' + i,
      at: change.at,
      operation: verbs[change.operation],
      kind: change.kind,
      title: row?.title || description,
      description: row
        ? description + (change.fields.length ? ' · ' + change.fields.join(', ') : '')
        : 'Revision ' + change.revision,
      row,
    })
  }
  return entries.sort((a, b) => b.at - a.at)
}

const projectId = (entry: LogEntry) =>
  entry.row?.kind === 'project' ? entry.row.id : (entry.row?.projectId ?? '')
const recordType = (entry: LogEntry) => (entry.kind ? names[entry.kind] : '')
const logDate = (entry: LogEntry) => dateKey(new Date(entry.at))

export function logFields(items: RecordItem[]) {
  const projects = new Map(items.filter((r) => r.kind === 'project').map((r) => [r.id, r.title]))
  const fields: Dimension<LogEntry>[] = [
    { label: 'Action', read: (e) => e.operation },
    { label: 'Record type', read: recordType },
    { label: 'Date', read: logDate },
    {
      label: 'Project',
      read: projectId,
      name: (id) => projects.get(id) ?? '',
    },
    { label: 'Undo available', read: (e) => (e.action?.canUndo ? 'Yes' : 'No') },
    { label: 'Title', read: (e) => e.title },
  ]
  function filter(entries: LogEntry[], query: string, operation: string) {
    const value = query.trim().toLowerCase()
    if (!value && !operation) return entries
    return entries.filter((entry) => {
      if (operation && entry.operation !== operation) return false
      if (!value) return true
      return [
        entry.title,
        entry.description,
        entry.operation,
        recordType(entry),
        logDate(entry),
        projects.get(projectId(entry)),
        entry.row?.id,
        entry.row && identifier(entry.row),
      ].some((text) => text?.toLowerCase().includes(value))
    })
  }
  return { fields, filter }
}
