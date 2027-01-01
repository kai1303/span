import { dateKey, moveDay, moveMonth, parseDay } from '../../../design-system/dates.ts'

type Range = { start: string; end: string }

function validDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && dateKey(parseDay(day)) === day
}

// Relative expressions stay in the saved query. Resolve them using calendar
// arithmetic so a change of daylight saving time never shifts a boundary.
function period(value: string, today: string): Range | undefined {
  const key = value.toLowerCase().replaceAll(' ', '-')
  if (/^(this|last)-week$/.test(key)) {
    const monday = moveDay(today, -((parseDay(today).getDay() + 6) % 7))
    const start = key === 'this-week' ? monday : moveDay(monday, -7)
    return { start, end: moveDay(start, 7) }
  }
  if (/^(this|last)-month$/.test(key)) {
    const first = today.slice(0, 8) + '01'
    const start = key === 'this-month' ? first : moveMonth(first, -1)
    return { start, end: moveMonth(start, 1) }
  }
  const start =
    key === 'today'
      ? today
      : key === 'yesterday'
        ? moveDay(today, -1)
        : key === 'tomorrow'
          ? moveDay(today, 1)
          : key
  if (validDay(start)) return { start, end: moveDay(start, 1) }
}

export function boundary(value: string, today: string) {
  const offset = /^-?([1-9]\d{0,3})(d|w)$/i.exec(value)
  if (offset) return moveDay(today, -Number(offset[1]) * (offset[2].toLowerCase() === 'w' ? 7 : 1))
  return period(value, today)?.start
}

export function updatedRange(value: string, today: string): Range | undefined {
  const duration = /^(?:last-)?([1-9]\d{0,3})-?(d|days?|w|weeks?)$/.exec(
    value.toLowerCase().replaceAll(' ', '-'),
  )
  if (!duration) return period(value, today)
  const days = Number(duration[1]) * (duration[2].startsWith('w') ? 7 : 1)
  return { start: moveDay(today, 1 - days), end: moveDay(today, 1) }
}

export function midnight(day: string) {
  const time = new Date(day + 'T00:00:00').getTime()
  if (!Number.isFinite(time)) throw Error('Choose a date in the supported calendar range.')
  return time
}

const periods = [
  { label: 'This week', value: 'this-week' },
  { label: 'Last week', value: 'last-week' },
  { label: 'This month', value: 'this-month' },
  { label: 'Last month', value: 'last-month' },
]
const days = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
]
const windows = [
  { label: 'Last 7 days', value: '7d' },
  { label: 'Last 30 days', value: '30d' },
  ...days,
  { label: 'Last 14 days', value: '14d' },
  ...periods,
]
const boundaries = [
  ...days,
  { label: '7 days ago', value: '7d' },
  { label: '30 days ago', value: '30d' },
  { label: 'Tomorrow', value: 'tomorrow' },
  ...periods.map(({ label, value }) => ({ label: 'Start of ' + label.toLowerCase(), value })),
]

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function dateSuggestions(op: 'updated' | 'before' | 'after', today: string, used: string[]) {
  if (op === 'updated') {
    return windows.map((item) => {
      const { start, end } = updatedRange(item.value, today)!
      const last = moveDay(end, -1)
      const short = (key: string) => shortDate.format(parseDay(key))
      return { ...item, hint: start === last ? start : short(start) + ' – ' + short(last) }
    })
  }
  const opposite = op === 'before' ? 'after:' : 'before:'
  const other = used
    .find((token) => token.startsWith(opposite))
    ?.slice(opposite.length)
    .replace(/^"|"$/g, '')
  const limit = other && boundary(other, today)
  return boundaries
    .map((item) => ({ ...item, hint: boundary(item.value, today)! }))
    .filter((item) => !limit || (op === 'before' ? item.hint > limit : item.hint < limit))
}
