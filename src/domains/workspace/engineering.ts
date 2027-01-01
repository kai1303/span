import type { RecordItem } from '../../workspace.ts'
import { ref, type RepoPull } from '../insights/flowTypes.ts'
import { releaseMatcher } from '../insights/releaseLink.ts'
import type { EngineeringActivity, Sample, Selection } from './github.ts'
import type { Pull } from './personalPulls.ts'
import { active } from './domain.ts'

export type Change = {
  key: string
  flow?: RepoPull
  personal?: Pull
  activity?: EngineeringActivity
  deployments: RecordItem[]
}

export function engineeringIndex(
  items: RecordItem[],
  now: number,
  pulls: RepoPull[],
  samples: Sample[],
  personal: Pull[],
  selection?: Pick<Selection, 'repos' | 'engineering' | 'flow' | 'insights'> | null,
) {
  const changes = new Map<string, Change>()
  const get = (key: string) => {
    const id = key.toLowerCase()
    let row = changes.get(id)
    if (!row) {
      row = { key, deployments: [] }
      changes.set(id, row)
    }
    return row
  }
  for (const p of personal) get(p.key).personal = p
  for (const p of pulls) if (p.created * 1000 <= now) get(ref(p)).flow = p
  if (selection?.engineering && selection.flow && selection.insights) {
    const selected = new Set(selection.repos.map((s) => s.toLowerCase()))
    for (const sample of samples) {
      if (!selected.has(sample.repo.toLowerCase())) continue
      for (const activity of sample.engineering ?? []) {
        const row = changes.get(sample.repo.toLowerCase() + '#' + activity.number)
        if (row?.flow) row.activity = activity
      }
    }
  }
  const match = releaseMatcher(pulls)
  const services = new Map(
    items
      .filter((r) => r.kind === 'service' && r.status !== 'Canceled')
      .map((r) => [r.id, r.service?.repository]),
  )
  for (const row of items) {
    const d = row.deployment
    if (row.kind !== 'deployment' || !d || d.at > now || row.status === 'Canceled') continue
    const { pull } = match(d, services.get(d.serviceId))
    if (pull) changes.get(ref(pull).toLowerCase())?.deployments.push(row)
  }
  for (const row of changes.values()) row.deployments.sort((a, b) => b.deployment!.at - a.deployment!.at)
  return changes
}
export type EngineeringIndex = ReturnType<typeof engineeringIndex>

export function taskChanges(task: RecordItem, index: EngineeringIndex) {
  if (task.kind !== 'issue' || task.status === 'Canceled') return []
  const labels = new Set(task.labels?.map((l) => l.trim().toLowerCase()))
  return [...labels]
    .filter((key) => /^[a-z0-9-]+\/[a-z0-9_.-]+#[1-9]\d*$/.test(key))
    .map((key): Change => index.get(key) ?? { key, deployments: [] })
}

export function ciStatus(change: Change) {
  const state = change.activity?.state ?? change.personal?.checks
  if (state === 'SUCCESS') return 'Checks passed'
  if (state === 'FAILURE' || state === 'ERROR') return 'Checks failed'
  if (state === 'EXPECTED' || state === 'PENDING') return 'Checks pending'
  return 'Checks unknown'
}

export function resumeTasks(items: RecordItem[]) {
  const saved = (row: RecordItem) => (row.checkpoint?.note.trim() ? row.checkpoint.at : 0)
  return items
    .filter((r) => r.kind === 'issue' && active(r) && (saved(r) || r.status === 'In Progress'))
    .sort((a, b) => saved(b) - saved(a) || b.updated - a.updated)
}

export function nextAction(task: RecordItem, changes: Change[]) {
  if (task.checkpoint?.note.trim()) return task.checkpoint.note
  const failing = changes.find((c) => ciStatus(c) === 'Checks failed' && !c.flow?.merged)
  if (failing) return 'Investigate failing checks on ' + failing.key
  if (
    changes.some(
      (c) => !c.flow?.merged && (c.activity?.decision ?? c.personal?.decision) === 'CHANGES_REQUESTED',
    )
  )
    return 'Address review feedback'
  return task.comments?.at(-1)?.body || 'Open the task to review recent activity and save a next step.'
}
