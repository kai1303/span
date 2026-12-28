import type { RecordItem } from '../../../workspace.ts'
import { attention } from '../domain.ts'
import type { Signal } from './briefingSignals.ts'
import type { Priority } from './management.ts'
import { priorityAdvice, type Advice } from './priorityMoves.ts'

export type Reminder = {
  id: string
  reminder: RecordItem
  day: string
  context: string
  reason: string
}

export const priorityLimit = 5

// Only primary records need attention. An owner, project or downstream neighbor
// mentioned as context is not itself a finding.
export function priorityNodeIds(signal: Signal | Reminder) {
  if ('reminder' in signal) return [signal.reminder.id]
  const rows =
    signal.category === 'Decision'
      ? signal.records.filter((r) => r.kind === 'decision')
      : signal.records.slice(0, 1)
  return rows.length ? rows.map((r) => r.id) : signal.claims.map((c) => 'evidence:' + c.id)
}

export function priorityQueue(items: RecordItem[], today: string, priorities: Priority[]) {
  const names = new Map(items.map((r) => [r.id, r.title]))
  const alerts = new Map<string, string>()
  const linked = new Map<string, Reminder[]>()
  const parents = new Map<string, string>()
  const ranked: { row: Signal | Reminder; score: number }[] = []
  const nested: (Signal | Reminder)[] = []
  for (const { signal, related, score } of priorities) {
    ranked.push({ row: signal, score })
    nested.push(...related)
    for (const finding of [signal, ...related]) {
      for (const id of priorityNodeIds(finding)) {
        if (!alerts.has(id))
          alerts.set(id, id.startsWith('evidence:') ? finding.title : finding.context || finding.category)
      }
    }
    if (signal.category === 'Risk')
      for (const path of signal.impact?.affected ?? []) {
        if (path.kind === 'issue' && !parents.has(path.id)) parents.set(path.id, signal.id)
      }
  }
  let overdue = 0
  const suggestions = priorityAdvice(items, today)
  const reminders = attention(items, today)
  // Insights also detects blocked deadlines beyond the two-day reminder window.
  const known = new Set(reminders.map(({ r }) => r.id))
  for (const [id, { move }] of suggestions) {
    if (move.id === 'deadlines' && !known.has(id))
      reminders.push({ r: move.rows[0], rank: 4, reason: 'soon', label: 'Deadline at risk' })
  }
  for (const { r, rank, label, reason } of reminders) {
    if (r.target && r.target < today) overdue++
    if (alerts.has(r.id)) continue
    const deadline = suggestions.get(r.id)?.move.id === 'deadlines'
    const description = deadline ? 'Deadline at risk' : label
    alerts.set(r.id, description)
    const row: Reminder = {
      id: 'reminder:' + r.id,
      reminder: r,
      day: r.kind === 'meeting' ? r.start : r.target,
      reason: description,
      context: [description, names.get(r.projectId) || names.get(r.owner ?? '')].filter(Boolean).join(' · '),
    }
    const parent = parents.get(r.id)
    if (parent) {
      const group = linked.get(parent) ?? []
      group.push(row)
      linked.set(parent, group)
      nested.push(row)
    } else {
      // Use the same scale as managementOverview. Overdue work outranks
      // routine upcoming commitments, below critical risks and open incidents.
      const score =
        rank === 0
          ? 34
          : rank === 1
            ? 30
            : deadline
              ? 23
              : reason === 'today' || reason === 'prep'
                ? 20
                : rank === 2
                  ? 16
                  : 10
      ranked.push({ row, score })
    }
  }
  ranked.sort((a, b) => b.score - a.score)
  const top = ranked.map((p) => p.row)
  const all = [...top, ...nested]
  const advice = new Map<string, Advice[]>()
  for (const row of all) {
    const matches: Advice[] = []
    for (const id of priorityNodeIds(row)) {
      const suggestion = suggestions.get(id)
      if (suggestion) {
        matches.push(suggestion)
        suggestions.delete(id)
      }
    }
    if (matches.length) advice.set(row.id, matches)
  }
  return { top: top.slice(0, priorityLimit), all, alerts, linked, overdue, advice }
}
