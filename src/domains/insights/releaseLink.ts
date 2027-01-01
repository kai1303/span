import type { Deployment } from '../operations/domain.ts'
import { repositoryName } from '../workspace/github.ts'
import type { RepoPull } from './flowTypes.ts'

// A revision belongs to a repository. A short SHA must be unique across the whole
// synced sample, even if the user has narrowed the visible date or project.
export function releaseMatcher(pulls: RepoPull[]) {
  // Bucket merged changes by PR number and the minimum accepted SHA prefix.
  // Keep collisions so a longer revision can disambiguate them before checking time.
  const index = new Map<string, RepoPull[]>()
  for (const p of pulls) {
    if (p.merged == null) continue
    const repo = p.repo.toLowerCase()
    const add = (suffix: string) => {
      const key = repo + ':' + suffix
      const list = index.get(key)
      if (list) list.push(p)
      else index.set(key, [p])
    }
    add('#' + p.number)
    if (p.sha) add(p.sha.toLowerCase().slice(0, 7))
  }
  return (d: Deployment, repository?: string): { pull?: RepoPull; gap?: string } => {
    const repo = repositoryName(repository ?? '').toLowerCase()
    const revision = d.revision?.trim().toLowerCase()
    if (!repo) return { gap: 'No GitHub repository on the service' }
    if (!revision) return { gap: 'No deployment revision' }
    const number = revision.startsWith(repo + '#') ? revision.slice(repo.length) : revision
    const matched = /^#\d+$/.test(number)
      ? (index.get(repo + ':' + number) ?? [])
      : /^[0-9a-f]{7,40}$/.test(revision)
        ? (index.get(repo + ':' + revision.slice(0, 7)) ?? []).filter((p) =>
            p.sha?.toLowerCase().startsWith(revision),
          )
        : []
    if (!matched.length) return { gap: 'No matching merge in the GitHub sample' }
    if (matched.length > 1) return { gap: 'Multiple merges match this revision' }
    if (matched[0].merged! * 1000 > d.at) return { gap: 'Merge occurred after deployment' }
    return { pull: matched[0] }
  }
}
