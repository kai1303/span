import { repositoryName } from '../workspace/github.ts'
import type { RepositoryNode } from '../workspace/knowledgeMap.ts'
import type { RepoPull } from '../insights/flowTypes.ts'
import type { Visit } from './model.ts'

const fullHash = (sha?: string) => !!sha && /^[a-f0-9]{40}$/i.test(sha)

// A local approval is authoritative even without an index. Older boards
// can recover a commit from the exact session or its saved lesson.
export function deliveryEvidence(
  visit: Visit,
  repositories: RepositoryNode[] = [],
  pulls: RepoPull[] = [],
  origin?: string,
) {
  const { run } = visit
  if (!visit.current || run.stage !== 'approved') return
  const names = new Set<string>()
  const commits = new Set<string>()
  function identify(slug?: string | null) {
    if (slug) names.add(repositoryName(slug).toLowerCase())
  }
  // A checkout path may have been re-registered for a different repository.
  identify(run.github)
  identify(origin)
  if (run.path.startsWith('github:')) identify(run.path.slice(7))
  for (const repo of repositories) {
    const sessions = repo.sessions.filter(
      (s) =>
        s.id === run.id &&
        s.task === run.task &&
        s.stage === 'approved' &&
        (!s.branch || s.branch === run.branch),
    )
    const lessons = repo.lessons?.filter((l) => l.session === run.id && l.ticket === run.task) ?? []
    if (sessions.length || lessons.length) identify(repo.github)
    for (const row of [...sessions, ...lessons])
      if (row.commit && fullHash(row.commit)) commits.add(row.commit.toLowerCase())
  }
  const fallback = commits.size === 1 && names.size <= 1 ? [...commits][0] : undefined
  const commit = run.commit?.toLowerCase() || fallback
  if (!commit || !fullHash(commit) || commit === run.base.toLowerCase()) return
  commits.add(commit)
  const name = names.size === 1 && commits.size === 1 ? [...names][0] : undefined
  const linked = pulls.filter(
    (p) =>
      name &&
      p.repo.toLowerCase() === name &&
      (p.head?.toLowerCase() === commit || (p.merged != null && p.sha?.toLowerCase() === commit)),
  )
  return { commit, pull: linked.length === 1 ? linked[0] : undefined }
}
