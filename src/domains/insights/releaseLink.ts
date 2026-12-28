import type { Deployment } from '../operations/domain.ts'
import { repositoryName } from '../workspace/github.ts'
import { ref, type RepoPull } from './flowTypes.ts'

// A revision belongs to a repository. A short SHA must be unique across the whole
// synced sample, even if the user has narrowed the visible date or project.
export function releaseMatcher(pulls: RepoPull[]) {
  const repos = new Map<string, RepoPull[]>()
  for (const p of pulls) {
    const key = p.repo.toLowerCase()
    const list = repos.get(key) ?? []
    list.push(p)
    repos.set(key, list)
  }
  return (d: Deployment, repository?: string): { pull?: RepoPull; gap?: string } => {
    const repo = repositoryName(repository ?? '').toLowerCase()
    const revision = d.revision?.trim().toLowerCase()
    if (!repo) return { gap: 'No GitHub repository on the service' }
    if (!revision) return { gap: 'No deployment revision' }
    const matched = (repos.get(repo) ?? []).filter(
      (p) =>
        p.merged != null &&
        (revision === '#' + p.number ||
          revision === ref(p).toLowerCase() ||
          (/^[0-9a-f]{7,40}$/.test(revision) && p.sha?.toLowerCase().startsWith(revision))),
    )
    if (!matched.length) return { gap: 'No matching merge in the GitHub sample' }
    if (matched.length > 1) return { gap: 'Multiple merges match this revision' }
    if (matched[0].merged! * 1000 > d.at) return { gap: 'Merge occurred after deployment' }
    return { pull: matched[0] }
  }
}
