import type { RecordItem } from '../../../workspace.ts'
import { reportable } from '../../insights/privacy.ts'
import { effort, type Estimate } from './model.ts'

const fields = { assisted: ['build', 'review'], delegated: ['prep', 'runtime', 'verify'] } as const
type Mode = Estimate['mode']
type Hours = Partial<Pick<Estimate, (typeof fields)[Mode][number]>>
type Source = { id: string; title: string; reason: string; human: number; runtime: number }
export type Suggestions = Partial<Record<Mode, { values: Hours; sources: Source[] }>>

const ignore = new Set(
  'the and for with from into new add fix test tests review update create implement improve remove change support issue task'.split(
    ' ',
  ),
)
function features(ticket: RecordItem) {
  const title = ticket.title.normalize('NFKC').toLowerCase().trim()
  const words = new Set(
    (title.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !ignore.has(w) && !/^\d+$/.test(w)),
  )
  const labels = new Set(ticket.labels?.map((l) => l.trim().toLowerCase()).filter(Boolean))
  return { title, words, labels }
}

function median(values: number[]) {
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2
}

// A ticket may appear in many what-if scenarios. Count only its latest complete
// selection before completion, never its unselected alternative or focus duration.
export function suggestions(items: RecordItem[], exampleHistory: Estimate[] = []) {
  const safe = reportable(items).filter((t) => t.kind === 'issue' || t.kind === 'commitment')
  const completed = new Map(safe.filter((t) => t.status === 'Completed').map((t) => [t.id, t]))
  const history = new Map<string, Estimate>()
  const plans = items
    .filter((r) => r.kind === 'report' && r.capacityPlan && r.status !== 'Canceled')
    .sort((a, b) => b.updated - a.updated)
  for (const plan of plans) {
    for (const row of plan.capacityPlan!.work) {
      const ticket = completed.get(row.id)
      if (!ticket || history.has(row.id) || (ticket.completedAt != null && plan.updated > ticket.completedAt))
        continue
      if (!effort(row).missing) history.set(row.id, row)
    }
  }
  for (const row of exampleHistory)
    if (completed.has(row.id) && !history.has(row.id)) history.set(row.id, row)
  const references = Array.from(history, ([id, row]) => {
    const ticket = completed.get(id)!
    return { ticket, row, ...features(ticket) }
  })
  const allowed = new Set(safe.map((t) => t.id))
  return (target: RecordItem): Suggestions => {
    if (!allowed.has(target.id) || !references.length) return {}
    const { words, labels, title } = features(target)
    const matches = references
      .flatMap((ref) => {
        const { ticket, row } = ref
        if (ticket.kind !== target.kind || ticket.id === target.id) return []
        const sameProject = !!target.projectId && target.projectId === ticket.projectId
        const shared = [...words].filter((word) => ref.words.has(word))
        const tags = [...labels].filter((tag) => ref.labels.has(tag))
        const exact = title === ref.title && !!title
        if (!exact && shared.length + tags.length < (sameProject ? 1 : 2)) return []
        const reason = exact
          ? 'Same title'
          : [sameProject ? 'Same project' : '', ...tags, ...shared].filter(Boolean).join(' · ')
        const score = (exact ? 100 : 0) + (sameProject ? 2 : 0) + tags.length * 2 + shared.length
        const cost = effort(row)
        const source = {
          id: ticket.id,
          title: ticket.title,
          reason,
          human: cost.work + cost.review,
          runtime: cost.runtime,
        }
        return [{ score, source, row, date: ticket.completedAt ?? ticket.updated }]
      })
      .sort((a, b) => b.score - a.score || b.date - a.date || a.source.id.localeCompare(b.source.id))
    const result: Suggestions = {}
    for (const mode of ['assisted', 'delegated'] as const) {
      const nearest = matches.filter((m) => m.row.mode === mode).slice(0, 5)
      if (!nearest.length) continue
      const values: Hours = {}
      for (const key of fields[mode]) values[key] = median(nearest.map((m) => m.row[key]!))
      result[mode] = { values, sources: nearest.map((m) => m.source) }
    }
    return result
  }
}

export function suggestedFields(row: Estimate, matches: Suggestions): Hours {
  const values = matches[row.mode]?.values
  const patch: Hours = {}
  if (values) for (const key of fields[row.mode]) if (row[key] == null) patch[key] = values[key]
  return patch
}
