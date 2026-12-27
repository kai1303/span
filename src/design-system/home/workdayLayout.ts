import { workdaySlots, type planWorkday, type WorkdaySlot } from './planner.ts'

const minimumRowHeight = 24
const verticalPadding = 4

export function workdayLayout(plan: ReturnType<typeof planWorkday>, shortestTask?: number) {
  const height = Math.max(48, plan.rows * minimumRowHeight)
  const slots = workdaySlots(plan, shortestTask)
  const positioned: (WorkdaySlot & { top: number; height: number; barHeight: number })[] = []

  // Each connected group shares the track. A booking starting at the end begins a new group.
  let first = 0
  while (first < slots.length) {
    let end = slots[first].end
    let rows = 1
    let next = first + 1
    while (next < slots.length && slots[next].start < end) {
      end = Math.max(end, slots[next].end)
      rows = Math.max(rows, slots[next].lane + 1)
      next++
    }
    const rowHeight = height / rows
    for (const slot of slots.slice(first, next)) {
      positioned.push({
        ...slot,
        top: slot.lane * rowHeight,
        height: rowHeight,
        barHeight: rowHeight - 2 * verticalPadding,
      })
    }
    first = next
  }
  return { height, slots: positioned }
}
