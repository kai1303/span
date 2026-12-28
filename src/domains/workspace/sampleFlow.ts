import type { RecordItem } from '../../workspace.ts'
import { hour, type Transitions, type RepoPull } from '../insights/flowTypes.ts'

// Only the example workspace supplies a synthetic pre-import timeline.
export function sampleFlow(items: RecordItem[], now: number, stored: Transitions) {
  const pulls: RepoPull[] = []
  const history: Transitions = { ...stored }
  const base = new Date(now)
  base.setHours(0, 0, 0, 0)
  for (let i = 1; i <= 14; i++) {
    const row = items.find((r) => r.id === 'ops-release-' + i)?.deployment
    if (!row) continue
    const repo =
      'span-example/' + (i === 5 ? 'search' : i === 12 ? 'events' : i % 2 ? 'payments' : 'checkout')
    const incidentRelease = i === 12 ? items.find((r) => r.id === 'ops-release-4')?.deployment : undefined
    const ship = i === 1 || i === 5
    const merged = Math.floor(
      (ship ? row.at - (i === 1 ? 27 : 4) * hour : base.getTime() - (i * 21 - 8) * hour) / 1000,
    )
    const approved = merged - ((i % 3) + 1) * 3600
    const first = approved - ((i % 4) + 1) * 3600
    const requested = first - (i > 7 ? 3 : 6 + i) * 3600
    pulls.push({
      repo,
      number: 100 + i,
      title:
        i === 1
          ? 'Add payment capture logs'
          : i === 5
            ? 'Update search evaluation dataset'
            : incidentRelease
              ? 'Audit event coverage'
              : 'Release ' + row.revision,
      created: requested - 4 * 3600,
      merged,
      requested,
      first,
      approved,
      sha: ship
        ? (row.revision?.padEnd(40, '0') ?? null)
        : (incidentRelease?.revision?.padEnd(40, '0') ?? null),
      partial: false,
      changes: i % 3 === 0 ? 1 : 0,
      draft: false,
      waiting: false,
      pending: null,
    })
  }
  for (const [i, title] of [
    'Handle gateway retries',
    'Keep receipts idempotent',
    'Tune query ranking',
  ].entries()) {
    const pending = Math.floor(now / 1000) - [48, 29, 5][i] * 3600
    pulls.push({
      repo: 'span-example/' + (i === 2 ? 'search' : 'payments'),
      number: 201 + i,
      title,
      created: pending - 7200,
      merged: null,
      sha: null,
      requested: null,
      first: null,
      approved: null,
      pending,
      changes: 0,
      draft: false,
      waiting: true,
      partial: false,
    })
  }
  for (const row of items.filter((r) => r.kind === 'issue')) {
    // A label edit can reorder records, so anchor simulated durations to the task ID.
    const i = Array.from(row.id).reduce((n, ch) => (31 * n + ch.charCodeAt(0)) % 997, 0)
    const old = history[row.id] ?? []
    if (old.length > 1 || !['In Progress', 'Completed'].includes(row.status)) continue
    const end = row.completedAt ?? now
    const start = end - (((i * 31) % 210) + 18) * hour
    const events: Transitions[string] = [
      [start - ((i % 4) + 3) * 24 * hour, 'Planned'],
      [start, 'In Progress'],
    ]
    if (row.completedAt) events.push([end, 'Completed'])
    history[row.id] = events
  }
  return { pulls, history }
}
