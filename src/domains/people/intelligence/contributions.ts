import { dateKey, moveDay } from '../../../design-system/dates.ts'
import type { RecordItem } from '../../../workspace.ts'
import { repositoryName, type Contribution, type GitHubUser, type Sample } from '../../workspace/github.ts'

export type Pull = Contribution & { repo: string }
export type Range = { from: string; through: string }
export function range(today: string, days: number, prior = false): Range {
  const through = moveDay(today, prior ? -days : 0)
  return { from: moveDay(through, 1 - days), through }
}
export const inRange = (day: string, p: Range) => day >= p.from && day <= p.through
export const githubDay = (seconds: number) => dateKey(new Date(seconds * 1000))
export function history(samples: Pick<Sample, 'repo' | 'history'>[]) {
  const pulls = samples
    .flatMap((s) => (s.history ?? []).map((pr) => ({ ...pr, repo: s.repo })))
    .sort((a, b) => b.merged - a.merged)
  const accounts = new Map<string, GitHubUser>()
  for (const pr of pulls)
    for (const user of [pr.author, ...pr.reviews.map((r) => r.user)])
      if (!accounts.has(user.id)) accounts.set(user.id, user)
  return { pulls, accounts }
}

// One edge per PR and reviewer, even after several rounds of review.
export function collaborations(pulls: Pull[], period: Range) {
  return pulls.flatMap((pr) => {
    const reviewers = new Map<string, { user: GitHubUser; at: number }>()
    for (const review of pr.reviews) {
      if (review.user.id === pr.author.id || !inRange(githubDay(review.at), period)) continue
      if (!reviewers.has(review.user.id)) reviewers.set(review.user.id, review)
    }
    return [...reviewers.values()].map(({ user, at }) => ({ pr, user, at }))
  })
}

export function teamActivity(items: RecordItem[], pulls: Pull[], period: Range) {
  const people = items
    .filter((r) => r.kind === 'person' && r.githubId)
    .sort((a, b) => a.title.localeCompare(b.title))
  const mapped = new Map(people.map((r) => [r.githubId!, r]))
  const edges = new Map<string, { from: string; to: string; rows: { pr: Pull; at: number }[] }>()
  const reviews = collaborations(pulls, period)
  for (const { pr, user, at } of reviews) {
    const from = mapped.get(user.id)?.id,
      to = mapped.get(pr.author.id)?.id
    if (!from || !to) continue
    const key = JSON.stringify([from, to])
    const edge = edges.get(key) ?? { from, to, rows: [] }
    edge.rows.push({ pr, at })
    edges.set(key, edge)
  }
  const merged = pulls.filter((pr) => inRange(githubDay(pr.merged), period))
  const repos = [...new Set(merged.map((pr) => pr.repo))].sort().map((repo) => {
    const rows = merged.filter((pr) => pr.repo === repo)
    const services = items.filter(
      (r) =>
        r.kind === 'service' &&
        repositoryName(r.service?.repository ?? '').toLowerCase() === repo.toLowerCase(),
    )
    const cells = people.map((person) => ({
      person,
      rows: rows.filter((pr) => pr.author.id === person.githubId),
    }))
    const unmapped = rows.filter((pr) => !mapped.has(pr.author.id))
    return { repo, services, rows, cells, unmapped, authors: new Set(rows.map((pr) => pr.author.id)).size }
  })
  return { people, edges: [...edges.values()], repos, reviews: reviews.length, reviewPairs: reviews }
}
