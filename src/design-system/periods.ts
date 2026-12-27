import { dateKey, moveDay, parseDay } from './dates.ts'

export const precisions = ['Day', 'Month', 'Quarter', 'Half-year', 'Year'] as const
export type Precision = (typeof precisions)[number]
export type Boundary = 'start' | 'end'
export const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
export const counts = { Month: 12, Quarter: 4, 'Half-year': 2, Year: 1 }

export function periodDate(year: number, mode: Exclude<Precision, 'Day'>, index: number, boundary: Boundary) {
  const width = 12 / counts[mode]
  return dateKey(
    boundary === 'start' ? new Date(year, index * width, 1, 12) : new Date(year, (index + 1) * width, 0, 12),
  )
}

export function inRange(date: string, min?: string, max?: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date >= '1000-01-01' &&
    dateKey(parseDay(date)) === date &&
    (!min || date >= min) &&
    (!max || date <= max)
  )
}

// Interpret short dates in local time. Broader periods require an explicit boundary.
export function typedDate(text: string, today: string, boundary?: Boundary) {
  const input = text.trim().toLowerCase()
  if (input === 'today') return today
  if (input === 'tomorrow') return moveDay(today, 1)
  const us = input.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  const key = us ? [us[3], us[1].padStart(2, '0'), us[2].padStart(2, '0')].join('-') : input
  if (inRange(key)) return key
  if (!boundary) return ''
  if (/^[1-9]\d{3}$/.test(input)) return periodDate(+input, 'Year', 0, boundary)
  const period = input.match(/^(q[1-4]|h[12]|[a-z]{3,})(?:\s+([1-9]\d{3}))?$/)
  if (!period) return ''
  const [, unit, year = today.slice(0, 4)] = period
  if (unit.length === 2)
    return periodDate(+year, unit[0] === 'q' ? 'Quarter' : 'Half-year', +unit[1] - 1, boundary)
  const month = months.findIndex((name) =>
    [name, name.slice(0, 3)].some((part) => part.toLowerCase() === unit),
  )
  return month === -1 ? '' : periodDate(+year, 'Month', month, boundary)
}
