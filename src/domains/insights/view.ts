import { moveDay } from '../../design-system/dates.ts'
import { inRange } from '../../design-system/periods.ts'

export const templates = [
  { key: 'weekly', title: 'Weekly engineering update', audience: 'Leadership', days: 7 },
  { key: 'delivery', title: 'Delivery review', audience: 'Engineering team', days: 7 },
  { key: 'monthly', title: 'Monthly engineering review', audience: 'CTO / VP Engineering', days: 30 },
  { key: 'reflection', title: 'Personal weekly reflection', audience: 'Personal use', days: 7 },
] as const

export type InsightRange = { from: string; to: string; days: number; custom: boolean }

// ISO day keys count calendar boundaries, independent of local daylight saving shifts.
export function dayCount(from: string, to: string) {
  return 1 + (Date.parse(to) - Date.parse(from)) / 86400000
}

export function customRange(query = '', today?: string): InsightRange | undefined {
  const params = new URLSearchParams(query)
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  if (inRange(from) && inRange(to, from, today)) return { from, to, days: dayCount(from, to), custom: true }
}

function templateFor(params: URLSearchParams) {
  return templates.find((t) => t.key === params.get('template')) ?? templates[0]
}

export function navigationRange(page: string, query?: string, today?: string) {
  const params = new URLSearchParams(query)
  const template = templateFor(params)
  const preset = Number(params.get('days'))
  const fallback = page === 'reports' ? template.days : page === 'insights' ? 7 : page === 'health' ? 84 : 30
  return customRange(query, today) ?? ([7, 30, 84, 90].includes(preset) ? preset : fallback)
}

export function insightView(page: string, query: string | undefined, today: string) {
  const params = new URLSearchParams(query)
  const template = templateFor(params)
  const days = navigationRange(page, query, today)
  const range =
    typeof days !== 'number'
      ? days
      : {
          from: moveDay(today, 1 - days),
          to: today,
          days,
          custom: false,
        }
  return { ...range, template, indicator: params.get('indicator') ?? '' }
}

export function insightsPath(
  page: string,
  range?: Pick<InsightRange, 'from' | 'to'> | number,
  selection = '',
) {
  const params = new URLSearchParams()
  if (typeof range === 'number') params.set('days', String(range))
  else if (range) {
    params.set('from', range.from)
    params.set('to', range.to)
  }
  if (selection) params.set(page === 'reports' ? 'template' : 'indicator', selection)
  return params.size ? page + '?' + params : page
}

export function duration(days: number) {
  return days === 1 ? '1 day' : days + ' days'
}
