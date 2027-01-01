import type { RecordItem } from '../../workspace.ts'
import { ref, type RepoPull } from '../insights/flowTypes.ts'
import { releaseMatcher } from '../insights/releaseLink.ts'
import { repositoryName } from './github.ts'

export type Development = {
  now: number
  pulls: RepoPull[]
  // EM examples use record IDs for service and deployment subjects.
  examples?: [string, string, string, string, string][]
}

type Node = (type: string, name: string) => string
type Link = (from: string, predicate: string, to: string) => void

// Project the current selection only. A repository or a similar title is never enough to join a PR to a task.
export function developmentGraph(
  items: RecordItem[],
  source: Development,
  known: Set<string>,
  node: Node,
  link: Link,
) {
  const { pulls, now } = source
  const tasks = new Map<string, string[]>()
  const repos = new Map<string, string>()
  const live = items.filter((r) => r.status !== 'Canceled')
  for (const row of live) {
    if (row.kind === 'service') {
      const repo = repositoryName(row.service?.repository ?? '').toLowerCase()
      if (repo) repos.set(row.id, repo)
    }
    if (row.kind !== 'issue') continue
    for (const label of new Set(row.labels?.map((s) => s.trim().toLowerCase()))) {
      if (!label.includes('#')) continue
      const ids = tasks.get(label) ?? []
      ids.push(row.id)
      tasks.set(label, ids)
    }
  }
  const match = releaseMatcher(pulls)
  const deployments = new Map<RepoPull, RecordItem[]>()
  for (const row of live) {
    const d = row.deployment
    if (row.kind !== 'deployment' || !d || d.at > now || d.outcome !== 'Deployed') continue
    const { pull } = match(d, repos.get(d.serviceId))
    if (!pull) continue
    const rows = deployments.get(pull) ?? []
    rows.push(row)
    deployments.set(pull, rows)
  }
  for (const pull of pulls) {
    if (pull.created * 1000 > now) continue
    const key = ref(pull).toLowerCase()
    const tracked = tasks.get(key) ?? []
    const shipped = deployments.get(pull) ?? []
    // Only workspace-linked changes enter the graph. Keep unrelated PRs and review identities out.
    if (!tracked.length && !shipped.length && !known.has(key)) continue
    const pr = node('pull request', key)
    const repo = node('repository', pull.repo.toLowerCase())
    link(pr, 'belongsToRepo', repo)
    for (const task of tracked) link(pr, 'addressesTask', task)
    const approval = !pull.partial && pull.approved != null && pull.approved * 1000 <= now
    if (approval || (pull.first != null && pull.first * 1000 <= now))
      link(node('code review', key + ' review'), approval ? 'approvesPull' : 'reviews', pr)
    if (pull.merged == null || pull.merged * 1000 > now) continue
    const commit =
      pull.sha && /^[a-f0-9]{40}$/i.test(pull.sha) ? node('commit', pull.sha.toLowerCase()) : undefined
    if (commit) link(pr, 'mergedAs', commit)
    for (const row of shipped) {
      const d = row.deployment!
      link(row.id, 'rollsOut', commit ?? pr)
      link(row.id, 'targetsEnvironment', node('environment', d.environment))
      link(d.serviceId, 'implementedIn', repo)
    }
  }
  for (const [from, subject, predicate, to, object] of source.examples ?? [])
    if (from !== 'service' && from !== 'deployment') link(node(from, subject), predicate, node(to, object))
    else if (live.some((r) => r.id === subject && r.kind === from)) link(subject, predicate, node(to, object))
}
