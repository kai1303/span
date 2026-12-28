import type { RecordItem } from '../../workspace.ts'
import { active, current, type Position, type Candidate } from './model.ts'
import { capacity } from './queries.ts'

export const hiringCommand = /^hiring\s+status\b/i

// Only computed counts, dates and workflow states leave Hiring. A local
// shortcut answers without attaching an applicant or CV to a model request.
export function hiringBrief(items: RecordItem[], lookup: string | undefined, today: string) {
  const roles = items.filter((r): r is Position => r.kind === 'position' && !!r.position)
  const applicants = items.filter((r): r is Candidate => r.kind === 'candidate' && !!r.candidate)
  const search = lookup?.trim().toLowerCase()
  const matches = search
    ? [...roles, ...applicants].filter(
        (r) => r.id.toLowerCase() === search || r.title.trim().toLowerCase() === search,
      )
    : []
  if (matches.length > 1) return 'Several hiring records match. Use the record ID from its link.'
  if (search && !matches.length)
    return 'No matching hiring record. Enter the exact name, position title or record ID.'
  const id = matches[0]?.id
  const candidate = applicants.find((r) => r.id === id)
  if (candidate) {
    const { stage, day } = current(candidate)
    const next = candidate.candidate.interviews
      .filter((i) => !i.canceled && !i.review && i.day >= today)
      .sort((a, b) => a.day.localeCompare(b.day))[0]
    return [
      'Current stage · ' + stage + ' since ' + day,
      active(candidate) && candidate.candidate.followUp && 'Follow-up · ' + candidate.candidate.followUp,
      active(candidate) && next && 'Next interview · ' + next.day + ' ' + next.time,
    ]
      .filter(Boolean)
      .join('\n')
  }
  const position = roles.find((r) => r.id === id)
  if (position) {
    const { hired, remaining, active: count } = capacity(position, applicants)
    return [
      position.position.state + ' · ' + hired + ' of ' + position.position.seats + ' seats filled',
      count + ' active applications · ' + Math.max(0, remaining) + ' seats remaining',
    ].join('\n')
  }
  const open = roles.filter((p) => capacity(p, applicants).available).length
  const pool = applicants.filter(active)
  const due = pool.filter((r) => r.candidate.followUp && r.candidate.followUp <= today).length
  return ['Open positions · ' + open, 'Active applications · ' + pool.length, 'Follow-ups due · ' + due].join(
    '\n',
  )
}
