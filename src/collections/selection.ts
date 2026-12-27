export type Selection = { ids: Set<string>; anchor?: string }

export function selectRow(previous: Selection, id: string, order: string[], range: boolean): Selection {
  const anchor = previous.anchor
  if (range && anchor && order.includes(anchor)) {
    const start = order.indexOf(anchor)
    const end = order.indexOf(id)
    return { anchor, ids: new Set(order.slice(Math.min(start, end), Math.max(start, end) + 1)) }
  }
  const ids = range ? new Set<string>() : new Set(previous.ids)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  return { anchor: ids.has(id) ? id : undefined, ids }
}

export function rowOrder(row: HTMLElement) {
  const group = row.closest('[data-record-group]') ?? row.parentElement!
  return Array.from(group.querySelectorAll<HTMLElement>('[data-record-row]'))
    .filter((el) => el.getClientRects().length && !el.matches(':disabled'))
    .map((el) => el.dataset.recordRow!)
}
