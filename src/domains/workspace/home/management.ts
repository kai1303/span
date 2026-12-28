import type { RibbonPath, RibbonNode } from '../../../design-system/home/sankey.ts'
import { followupKey } from '../recommendations.ts'
import type { Signal } from './briefingSignals.ts'
import type { ImpactPath } from './impactAnalysis.ts'

export type Priority = {
  signal: Signal
  related: Signal[]
  reasons: string[]
  score: number
}

// A commitment belongs to one priority only, even if multiple risks touch it.
// Keep every original finding and approval identity in the expanded briefing.
export function managementOverview(signals: Signal[], today: string, followups?: Set<string>) {
  const linked = new Map<string, Signal>()
  const projects = new Set<string>()
  const unassigned = new Set<string>()
  const due = (s: Signal) => (s.day && s.category !== 'Ownership' && s.category !== 'Decision' ? s.day : '')
  const rows: Priority[] = signals.map((signal) => {
    const affected = signal.impact?.affected ?? []
    const critical = signal.category === 'Risk' && signal.rank === 0
    const reasons: string[] = []
    const work = signal.records[0]
    const review = followups?.has(followupKey(signal))
    if (critical && !signal.context.startsWith('Critical')) reasons.push('Critical risk')
    if (review) reasons.push('Needs follow-up')
    for (const r of [...signal.records, ...affected]) {
      if (r.kind === 'project') projects.add(r.id)
      const owner = 'ids' in r ? r.ownerId : r.owner
      if (!owner && r.kind === 'commitment') unassigned.add(r.id)
    }
    const size = affected.length
    const score =
      (critical ? 250 : work?.kind === 'incident' ? 24 : 0) +
      (3 - Math.min(3, signal.rank)) * 10 +
      (review ? 32 : 0) +
      Math.min(20, size * 3)
    if (signal.category === 'Commitment' && work?.kind === 'commitment') linked.set(work.id, signal)
    return { signal, related: [], score, reasons }
  })
  const order = (a: Priority, b: Priority) =>
    b.score - a.score ||
    (due(a.signal) || '~').localeCompare(due(b.signal) || '~') ||
    a.signal.title.localeCompare(b.signal.title)
  const grouped = new Set<Signal>()
  for (const row of [...rows].sort(order)) {
    const { signal: s, reasons } = row
    const impacts = s.impact?.affected ?? []
    if (s.category === 'Risk') {
      for (const p of impacts) {
        const other = linked.get(p.id)
        if (other && !grouped.has(other)) {
          row.related.push(other)
          grouped.add(other)
        }
      }
    }
    const members = [s, ...row.related]
    const overdue = members.filter((m) => due(m) && due(m) < today).length
    const missing = members.filter((m) => m.records[0]?.kind === 'commitment' && !m.records[0].owner).length
    const todayCount = members.filter((m) => due(m) === today).length
    if (impacts.length) reasons.push(impacts.length + (s.impact?.limited ? '+' : '') + ' affected')
    // The risk summary covers the entire impact list. Ranking still uses the grouped findings.
    const late =
      s.category === 'Risk' && impacts.length
        ? impacts.filter((p) => p.target && p.target < today).length
        : overdue
    if (late && !s.context.startsWith('Overdue')) reasons.push(late + ' overdue')
    if (todayCount && row.related.length) reasons.push(todayCount + ' due today')
    if (missing) reasons.push(missing + ' unassigned')
    if (row.related.some((m) => followups?.has(followupKey(m)))) {
      row.score += 32
      reasons.push('Linked follow-up')
    }
    row.score += Math.min(overdue, 3) * 22 + Math.min(todayCount, 2) * 12 + Math.min(missing, 2) * 10
  }
  const priorities = rows.filter((r) => !grouped.has(r.signal)).sort(order)
  return {
    priorities,
    projects: projects.size,
    unassigned: unassigned.size,
    risks: signals.filter((s) => s.category === 'Risk').length,
    overdue: signals.filter((s) => s.category === 'Commitment' && due(s) && due(s) < today).length,
  }
}

export type Exposure = RibbonPath & { signal: Signal; path: ImpactPath; via: string[] }
const colors: Record<string, string> = {
  risk: '#ef908a',
  incident: '#efb46c',
  project: '#9a9df4',
  service: '#70c7b4',
  commitment: '#e9b86a',
  issue: '#71bfa9',
  objective: '#a2a6ff',
}
const node = (id: string, label: string, kind: string, order?: number): RibbonNode => ({
  id,
  label,
  color: colors[kind] ?? '#87b8ed',
  order,
})

// One ribbon unit per distinct downstream endpoint per finding. A direct
// exposure with no third record uses a category heading, never an invented link.
export function exposurePaths(rows: Priority[]) {
  const paths: Exposure[] = []
  let partial = false
  const stages = [new Set<string>(), new Set<string>(), new Set<string>()]
  function add(entry: Exposure) {
    if (paths.length >= 72 || entry.steps.some((n, i) => !stages[i].has(n.id) && stages[i].size >= 5)) {
      partial = true
      return
    }
    entry.steps.forEach((n, i) => stages[i].add(n.id))
    paths.push(entry)
  }
  for (const [order, { signal }] of rows.entries()) {
    const impact = signal.impact,
      anchor = signal.records[0]
    if (!impact || !anchor || signal.category !== 'Risk') continue
    partial ||= impact.limited
    const byId = new Map(impact.affected.map((p) => [p.id, p]))
    const middle = new Set(impact.affected.flatMap((p) => p.ids.slice(1, -1)))
    const root = impact.roots.find((r) => r.recordedCause)
    for (const path of impact.affected) {
      if (middle.has(path.id)) continue
      const via = path.ids
      const first = byId.get(via[1])
      const dest =
        path.kind === 'issue' || path.kind === 'commitment'
          ? node('kind:' + path.kind, path.kind === 'issue' ? 'Tasks' : 'Commitments', path.kind, order)
          : node(path.id, path.title, path.kind, order)
      const source = node(anchor.id, anchor.title, anchor.kind)
      const steps: RibbonPath['steps'] =
        via.length > 2 && first
          ? [source, node(first.id, first.title, first.kind), dest]
          : [
              root
                ? node(root.id, root.title, root.kind)
                : node(
                    'group:' + anchor.kind,
                    anchor.kind === 'incident' ? 'Incident' : signal.category,
                    anchor.kind,
                  ),
              source,
              dest,
            ]
      add({
        id: JSON.stringify([signal.id, path.id]),
        steps,
        signal,
        path,
        via: (via.length === 2 || !first) && root ? [root.id, ...via] : via,
      })
    }
  }
  return { paths, partial }
}
