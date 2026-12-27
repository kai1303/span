import type { CalendarEvent, Meeting, Metric } from './design-system'
import { dateKey, moveDay } from './design-system/dates'

export const today = dateKey(new Date())
export const exampleTime = new Date(today + 'T09:40')
export const sampleMeetings: Meeting[] = [
  {
    id: 'standup',
    date: today,
    time: '09:00',
    durationMinutes: 30,
    title: 'Standup',
    detail: 'Platform',
    tone: 'violet',
  },
  {
    id: 'sync',
    date: today,
    time: '10:00',
    durationMinutes: 30,
    title: 'Engineering sync',
    detail: 'Platform',
    tone: 'violet',
  },
  {
    id: 'one',
    date: today,
    time: '11:00',
    durationMinutes: 45,
    title: '1:1 with Maya',
    detail: 'Growth goals',
    tone: 'mint',
  },
  {
    id: 'review',
    date: today,
    time: '11:30',
    durationMinutes: 30,
    title: 'Release review',
    detail: 'Search migration',
    tone: 'amber',
  },
  {
    id: 'product',
    date: today,
    time: '13:00',
    durationMinutes: 60,
    title: 'Product review',
    detail: 'Onboarding',
    tone: 'violet',
  },
  {
    id: 'hiring',
    date: today,
    time: '16:00',
    durationMinutes: 30,
    title: 'Hiring sync',
    detail: 'Engineering',
    tone: 'mint',
  },
]
export const tasks = [
  { id: 'api', title: 'Review API proposal', durationMinutes: 60 },
  { id: 'brief', title: 'Write planning brief', durationMinutes: 90 },
  { id: 'triage', title: 'Triage platform issues', durationMinutes: 30 },
]
export const events: CalendarEvent[] = [
  ...[-24, -21, -19, -14, -10, -8, -6, -4, -3, -1, 1, 3, 6, 8, 11, 13, 16, 18, 22, 24, 29, 32, 38].map(
    (offset, i) => ({
      id: 'event' + i,
      date: moveDay(today, offset),
      title: ['Iteration planning', 'Design review', 'Migration target'][i % 3],
      time: ['10:00', '15:00', ''][i % 3],
      detail: ['45 min · Engineering', '30 min · Product', 'Search migration'][i % 3],
      tone: (['violet', 'mint', 'amber'] as const)[i % 3],
    }),
  ),
]
const sampleDays = Array.from({ length: 60 }, (_, i) => ({
  closed: [3, 4, 2, 6, 5, 2, 3, 7, 2, 5, 4, 3, 5, 6, 2, 3, 1][i % 17],
  hours: [14, 23, 19, 18, 17, 11, 12, 17, 14, 16, 20, 13, 12, 18, 10, 11, 9, 13, 14][i % 19],
  reviews: [1, 3, 2, 5, 2, 1, 4, 3, 4, 2, 3, 1, 2, 4, 6, 3, 2, 4, 5, 6, 4, 3, 7][i % 23],
}))
export function metrics(range: number): Metric[] {
  const span = (field: 'closed' | 'hours' | 'reviews') => {
    const period = (offset: number) => {
      const rows = sampleDays.slice(60 - offset - range, 60 - offset)
      return rows.reduce((sum, row) => sum + row[field], 0) / (field === 'hours' ? range : 1)
    }
    return {
      value: period(0),
      previous: period(range),
    }
  }
  return [
    { id: 'issues', label: 'Issues completed', tone: 'violet', ...span('closed') },
    {
      id: 'cycle',
      label: 'Average cycle time',
      unit: 'h',
      tone: 'mint',
      lowerIsBetter: true,
      ...span('hours'),
    },
    { id: 'reviews', label: 'Reviews completed', tone: 'amber', ...span('reviews') },
  ]
}
