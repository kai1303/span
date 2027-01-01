import { moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { unresolved } from '../delivery/domain.ts'
import { active } from './domain.ts'
import type { PersonalPull, Sample, Selection } from './github.ts'

export type Pull = PersonalPull & { repo: string; key: string }
export type QueueTab = 'mine' | 'reviews'

export function pullStatus(pr: PersonalPull) {
  if (pr.draft) return 'Draft'
  if (pr.merge === 'DIRTY') return 'Conflicts'
  if (pr.checks === 'FAILURE' || pr.checks === 'ERROR') return 'Checks failed'
  if (pr.decision === 'CHANGES_REQUESTED') return 'Changes requested'
  if (pr.merge === 'BEHIND') return 'Update branch'
  if (pr.checks === 'PENDING' || pr.checks === 'EXPECTED') return 'Checks pending'
  if (pr.decision === 'REVIEW_REQUIRED') return 'Approval needed'
  if (pr.merge === 'CLEAN') return 'Ready to merge'
  if (pr.merge === 'BLOCKED') return 'Merge blocked'
  if (pr.merge === 'UNSTABLE') return 'Unstable'
  if (pr.merge === 'HAS_HOOKS') return 'Hooks required'
  return 'Merge unknown'
}

export const loadingPulls = 'Loading pull requests'

export function pullFeedIssue(
  data:
    | { selection: Pick<Selection, 'personal'> | null; paused: boolean; error: string | null; synced: number }
    | undefined,
  offline: boolean,
  now: number,
  requirePersonal = true,
) {
  if (offline) return 'GitHub sync unavailable'
  if (!data) return loadingPulls
  if (requirePersonal && !data.selection?.personal)
    return 'Enable My pull requests and review inbox in GitHub sync.'
  if (!data.selection) return 'Connect GitHub to see linked pull requests.'
  if (data.paused) return 'GitHub sync paused'
  if (data.error) return 'GitHub sync failed'
  if (!data.synced || now - data.synced * 1000 > 1800000) return 'GitHub snapshot is over 30 minutes old'
  return ''
}

export function pullQueue(selection: Pick<Selection, 'personal' | 'repos'> | null, samples: Sample[]) {
  const mine: Pull[] = [],
    reviews: Pull[] = []
  const selected = new Set(selection?.personal ? selection.repos.map((r) => r.toLowerCase()) : [])
  let partial = false
  for (const { repo, personal } of samples) {
    if (!selected.has(repo.toLowerCase())) continue
    if (!personal || personal.partial) partial = true
    for (const pr of personal?.pulls ?? []) {
      const row = { ...pr, repo, key: repo + '#' + pr.number }
      if (pr.mine) mine.push(row)
      else if (!pr.draft) reviews.push(row)
    }
  }
  const urgent = (pr: Pull) =>
    ['Conflicts', 'Checks failed', 'Changes requested', 'Update branch'].includes(pullStatus(pr))
  mine.sort((a, b) => Number(urgent(b)) - Number(urgent(a)) || b.updated - a.updated)
  reviews.sort((a, b) => (a.requestedAt ?? Infinity) - (b.requestedAt ?? Infinity) || a.updated - b.updated)
  const approvals = mine.filter(
    (pr) =>
      !pr.draft &&
      pr.requests > 0 &&
      pr.decision !== 'CHANGES_REQUESTED' &&
      pr.decision !== 'APPROVED' &&
      pr.merge !== 'CLEAN',
  )
  return { mine, reviews, approvals, partial }
}

export function waitingOn(items: RecordItem[]) {
  return items
    .filter(
      (row) =>
        (row.kind === 'issue' &&
          active(row) &&
          row.labels?.some((s) => ['waiting on', 'blocked'].includes(s.trim().toLowerCase()))) ||
        (row.category === 'Dependency' && unresolved(row, items)),
    )
    .sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999') || a.title.localeCompare(b.title))
}

export function followUp(today: string, pr?: Pull): Partial<RecordItem> {
  return {
    target: moveDay(today, 1),
    labels: ['Waiting on', ...(pr && pr.key.length <= 100 ? [pr.key] : [])],
    ...(pr && {
      title: 'Follow up on ' + pr.key,
      body: 'https://github.com/' + pr.repo + '/pull/' + pr.number,
    }),
  }
}
