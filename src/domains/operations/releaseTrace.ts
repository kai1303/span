import type { RecordItem } from '../../workspace.ts'
import { ref, type RepoPull } from '../insights/flowTypes.ts'
import { reportable } from '../insights/privacy.ts'
import { releaseMatcher } from '../insights/releaseLink.ts'
import { repositoryName } from '../workspace/github.ts'
import type { Release } from './catalog.ts'

export function traceEligibility(row: Release, service: RecordItem, now: number) {
  const d = row.deployment
  if (row.status === 'Canceled' || d.outcome === 'Pipeline failed')
    return 'No release reached this environment.'
  if (d.at > now) return 'The deployment is upcoming.'
  if (!service.service || service.id !== d.serviceId || service.status === 'Canceled')
    return 'Service unavailable.'
  if (!repositoryName(service.service.repository ?? ''))
    return 'Add a GitHub repository to the service to trace this release.'
  if (!d.revision?.trim()) return 'Add a merge commit or PR number to the deployment revision.'
}

export type ReleaseTrace = {
  pull?: RepoPull
  tasks: RecordItem[]
  gap?: string
}

export function traceRelease(
  row: Release,
  service: RecordItem,
  items: RecordItem[],
  pulls: RepoPull[],
  now: number,
): ReleaseTrace {
  const unavailable = traceEligibility(row, service, now)
  if (unavailable) return { tasks: [], gap: unavailable }
  const { pull, gap } = releaseMatcher(pulls)(row.deployment, service.service?.repository)
  if (!pull) return { tasks: [], gap }
  const reference = ref(pull)
  const followUps = new Set(items.filter((r) => r.incident?.causedBy === row.id).map((r) => r.id))
  followUps.add(row.id)
  const tasks = reportable(items).filter(
    (task) =>
      task.kind === 'issue' &&
      task.status !== 'Canceled' &&
      (!task.sourceId || !followUps.has(task.sourceId)) &&
      task.labels?.some((label) => label.trim().toLowerCase() === reference.toLowerCase()),
  )
  return {
    pull,
    tasks,
    gap: tasks.length ? undefined : 'No linked task. Use the task label ' + reference + '.',
  }
}
