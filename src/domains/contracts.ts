import type { RecordItem, Kind } from '../workspace'
export type FieldProps = {
  form?: boolean
  item: RecordItem
  items: RecordItem[]
  update: (patch: Partial<RecordItem>) => void
}
export type SummaryProps = {
  page: string
  items: RecordItem[]
  today: string
  open: (item: RecordItem) => void
  create: (kind: Kind, preset?: Partial<RecordItem>) => void
  edit: (item: RecordItem) => void
  go: (page: string) => void
}
export type DetailProps = SummaryProps & { item: RecordItem }
