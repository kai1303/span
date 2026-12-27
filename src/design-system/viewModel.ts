export type Dimension<T> = {
  label: string
  read: (row: T) => string | string[]
  name?: (value: string) => string
  multiple?: boolean
}
export type Condition = { id: string; field: string; exclude: boolean; values: string[] }
export type FilterGroup = { id: string; mode: 'and' | 'or'; children: (Condition | FilterGroup)[] }
export const emptyGroup = (id = 'root'): FilterGroup => ({ id, mode: 'and', children: [] })
export function fieldValues<T>(field: Dimension<T>, row: T) {
  const value = field.read(row)
  return Array.isArray(value) ? (value.length ? [...new Set(value)] : ['']) : [value]
}
export function valueName<T>(field: Dimension<T>, value: string) {
  return value ? field.name?.(value) || value : 'None'
}
export function breakdown<T>(rows: T[], field: Dimension<T>) {
  const counts = new Map<string, number>()
  for (const row of rows)
    for (const value of fieldValues(field, row)) counts.set(value, (counts.get(value) ?? 0) + 1)
  return Array.from(counts, ([value, count]) => ({ value, count, label: valueName(field, value) })).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  )
}
export function filterView<T>(rows: T[], fields: Dimension<T>[], root: FilterGroup) {
  const index = new Map(fields.map((field) => [field.label, field]))
  function compile(group: FilterGroup): ((row: T) => boolean) | undefined {
    const tests: ((r: T) => boolean)[] = []
    for (const node of group.children) {
      if ('children' in node) {
        const test = compile(node)
        if (test) tests.push(test)
      } else {
        const field = index.get(node.field)
        if (!field || !node.values.length) continue
        tests.push(
          (row) => fieldValues(field, row).some((value) => node.values.includes(value)) !== node.exclude,
        )
      }
    }
    if (!tests.length) return
    return group.mode === 'and'
      ? (row) => tests.every((test) => test(row))
      : (row) => tests.some((test) => test(row))
  }
  const test = compile(root)
  return test ? rows.filter(test) : rows
}
export function groupedRows<T>(rows: T[], field?: Dimension<T>) {
  if (!field) return [{ value: '', title: '', rows }]
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const value = fieldValues(field, row)[0]
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value)!.push(row)
  }
  return Array.from(groups, ([value, rows]) => ({ value, title: valueName(field, value), rows }))
}
