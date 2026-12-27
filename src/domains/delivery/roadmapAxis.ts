import type { Plan } from './roadmap.ts'

const day = 86400000
const month = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const dateLabel = (v: number | string) => date.format(new Date(v))

const range = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
export const rangeLabel = ({ from, to }: Plan) => range.formatRange(from, to)

/** Tick and bar positions share one inclusive day scale. Limit long plans to a handful of year bands. */
export function axisFor({ from, to, marker }: Plan) {
  const span = to - from + day
  const days = span / day
  const position = (v: number) => (100 * (v - from)) / span
  const bands = []
  const ticks = []
  const stride = days <= 185 ? 1 : days <= 540 ? 3 : 12 * Math.ceil(days / 2200)
  for (let start = from; start <= to; ) {
    const d = new Date(start)
    d.setUTCDate(1)
    d.setUTCMonth(Math.floor(d.getUTCMonth() / stride) * stride + stride)
    if (stride >= 12) d.setUTCMonth(0)
    const end = Math.min(+d, to + day)
    const label =
      stride === 1
        ? month.format(start)
        : stride === 3
          ? 'Q' + (Math.floor(new Date(start).getUTCMonth() / 3) + 1) + ' ' + new Date(start).getUTCFullYear()
          : String(new Date(start).getUTCFullYear())
    bands.push({ label, left: position(start), width: position(end) - position(start) })
    start = end
  }
  if (stride === 1) {
    const monday = from + ((8 - new Date(from).getUTCDay()) % 7) * day
    const step = 7 * Math.ceil(days / 56)
    for (let v = monday; v <= to; v += step * day) {
      const left = position(v + day / 2)
      ticks.push({ left, label: String(new Date(v).getUTCDate()) })
    }
  } else if (stride === 3) {
    const d = new Date(from)
    d.setUTCDate(1)
    for (; +d <= to; d.setUTCMonth(d.getUTCMonth() + Math.ceil(days / 280))) {
      if (+d >= from) ticks.push({ left: position(+d), label: month.format(d).slice(0, 3) })
    }
  }
  return { bands, ticks, today: marker >= 0 && marker <= 100 ? marker : undefined }
}

export type Axis = ReturnType<typeof axisFor>
