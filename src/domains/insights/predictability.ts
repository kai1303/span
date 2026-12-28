import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { completedIn } from './activity.ts'
import type { InsightRange } from './view.ts'

type Group = { key: string; label: string; color: string; current: RecordItem[] }
const byTarget = (a: RecordItem, b: RecordItem) => a.target.localeCompare(b.target)
const completed = (r: RecordItem) => (r.completedAt ? dateKey(new Date(r.completedAt)) : undefined)

function deadlineWindow(work: RecordItem[], range: InsightRange, today: string) {
  const rows = work.filter((r) => r.target >= range.from && r.target <= range.to).sort(byTarget)
  const groups: Group[] = [
    { key: 'met', label: 'Met', color: 'var(--positive)', current: [] },
    { key: 'late', label: 'Late', color: 'var(--warning)', current: [] },
    { key: 'overdue', label: 'Overdue', color: 'var(--negative)', current: [] },
    { key: 'pending', label: 'Due today', color: 'var(--link)', current: [] },
    { key: 'unknown', label: 'Unknown', color: 'var(--muted)', current: [] },
  ]
  const [met, late, overdue, pending, unknown] = groups
  for (const row of rows) {
    if (row.status !== 'Completed') {
      const group = row.target < today ? overdue : pending
      group.current.push(row)
    } else {
      const day = completed(row)
      const group = !day ? unknown : day <= row.target ? met : late
      group.current.push(row)
    }
  }
  const total = met.current.length + late.current.length + overdue.current.length
  const hit = met.current.length
  return {
    range,
    rows,
    groups: groups.filter((g) => g.current.length),
    hit,
    total,
    rate: total ? Math.round((100 * hit) / total) : undefined,
  }
}

function riskReason(row: RecordItem, tomorrow: string) {
  if (row.labels?.some((l) => l.trim().toLowerCase() === 'blocked')) return 'Blocked'
  if (row.target <= tomorrow && (row.status === 'Backlog' || row.status === 'Planned')) return 'Not started'
}

// Callers supply the same reportable, non-canceled work as the delivery scorecard.
export function outlook(work: RecordItem[], today: string) {
  const range = { from: today, to: moveDay(today, 6), days: 7, custom: false }
  const tomorrow = moveDay(today, 1)
  const rows = work
    .filter((r) => r.status !== 'Completed' && r.target >= today && r.target <= range.to)
    .sort(byTarget)
  const flagged: RecordItem[] = [],
    other: RecordItem[] = []
  for (const r of rows) {
    if (riskReason(r, tomorrow)) flagged.push(r)
    else other.push(r)
  }
  const groups: Group[] = [
    { key: 'flagged', label: 'At risk', color: 'var(--warning)', current: flagged },
    { key: 'other', label: 'Other due', color: 'var(--accent-icon)', current: other },
  ]
  return { range, rows, groups, flagged }
}

export function predictability(work: RecordItem[], range: InsightRange, today: string) {
  const prior = { ...range, from: moveDay(range.from, -range.days), to: moveDay(range.from, -1) }
  return {
    current: deadlineWindow(work, range, today),
    previous: deadlineWindow(work, prior, today),
    upcoming: range.to === today ? outlook(work, today) : undefined,
    recent:
      range.to === today
        ? completedIn(
            work.filter((r) => r.completedAt),
            moveDay(today, -7),
            moveDay(today, -1),
          )
        : [],
  }
}

export function deadlineEvidence(row: RecordItem, today: string) {
  const due = 'Due ' + row.target
  if (row.status === 'Completed') {
    const day = completed(row)
    return due + ' · ' + (day ? 'Completed ' + day : 'Completion date missing')
  }
  const reason = row.target < today ? 'Overdue' : riskReason(row, moveDay(today, 1))
  return [due, reason, row.status].filter(Boolean).join(' · ')
}
