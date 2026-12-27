// A calendar key always represents a local day. Use noon for DST transitions.
export function dateKey(d: Date) {
  return [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export const parseDay = (value: string) => new Date(value + 'T12:00:00')
export function moveDay(value: string, delta: number) {
  const d = parseDay(value)
  d.setDate(d.getDate() + delta)
  return dateKey(d)
}
export function moveMonth(value: string, delta: number) {
  const d = parseDay(value),
    n = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + delta)
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(n, end))
  return dateKey(d)
}
export function calendarDays(value: string, start: 0 | 1 = 1) {
  const first = value.slice(0, 7) + '-01'
  const offset = (parseDay(first).getDay() + 7 - start) % 7
  return Array.from({ length: 42 }, (_, i) => moveDay(first, i - offset))
}
export function comparison(value: number, previous: number) {
  if (previous === 0) return value === 0 ? 0 : null
  return ((value - previous) / Math.abs(previous)) * 100
}
