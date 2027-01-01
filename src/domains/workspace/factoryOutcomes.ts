import type { RecordItem } from '../../workspace.ts'
import { releaseMatcher } from '../insights/releaseLink.ts'
import { repositoryName } from './github.ts'
import type { Development } from './developmentGraph.ts'
import type { FactorySession } from './factoryGraph.ts'

// A workspace deployment may reference the exact local commit, or a merged PR
// whose recorded head was that commit. A ticket, branch or service name alone cannot prove delivery.
export function factoryOutcomes(rows: RecordItem[], development?: Development) {
  const services = new Map<string, string>()
  const causes = new Map<string, RecordItem[]>()
  const releases = new Map<string, RecordItem[]>()
  if (development) {
    const { now, pulls } = development
    const match = releaseMatcher(pulls)
    for (const row of rows) {
      if (row.status === 'Canceled') continue
      if (row.kind === 'service') {
        const repo = repositoryName(row.service?.repository ?? '').toLowerCase()
        if (repo) services.set(row.id, repo)
      }
      const i = row.incident
      if (i?.causedBy && i.environment === 'Production' && i.at <= now) {
        const incidents = causes.get(i.causedBy) ?? []
        incidents.push(row)
        causes.set(i.causedBy, incidents)
      }
    }
    for (const row of rows) {
      const d = row.deployment
      if (
        !d ||
        row.status === 'Canceled' ||
        d.outcome !== 'Deployed' ||
        d.at > now ||
        d.environment !== 'Production'
      )
        continue
      const repo = services.get(d.serviceId)
      if (!repo) continue
      const pull = match(d, repo).pull
      for (const sha of new Set([d.revision?.trim(), pull?.head])) {
        if (!sha || !/^[0-9a-f]{40}$/i.test(sha)) continue
        const key = repo + ':' + sha.toLowerCase()
        const list = releases.get(key) ?? []
        list.push(row)
        releases.set(key, list)
      }
    }
  }
  return (run: FactorySession, repo: string | null) => {
    const earliest = run.deliveredAt ?? run.created
    if (!repo || run.stage !== 'approved' || !run.commit || !earliest) return []
    const deployments = releases.get(repo + ':' + run.commit.toLowerCase()) ?? []
    return deployments
      .filter((r) => r.deployment!.at >= earliest)
      .map((deployment) => ({
        deployment,
        incidents: (causes.get(deployment.id) ?? []).filter(
          (i) =>
            i.incident!.serviceId === deployment.deployment!.serviceId &&
            i.incident!.at >= deployment.deployment!.at,
        ),
      }))
  }
}

export type Outcomes = ReturnType<ReturnType<typeof factoryOutcomes>>

export function repairSummary(sessions: FactorySession[]) {
  const repaired = sessions.filter((s) => s.repairs?.length)
  if (!repaired.length) return
  const reasons = new Map<string, number>()
  let total = 0
  for (const run of repaired) {
    for (const [i, stage] of run.repairs!.entries()) {
      const name = run.repairReasons?.[i] ?? (stage === 'checking' ? 'Testing finding' : 'Review finding')
      reasons.set(name, (reasons.get(name) ?? 0) + 1)
      total++
    }
  }
  const counts = [...reasons].sort((a, b) => b[1] - a[1]).map(([reason, n]) => reason + ' × ' + n)
  return (
    `${repaired.length} of ${sessions.length} visible Factory sessions needed repairs (${total} total). ` +
    counts.join(' · ')
  )
}
