import { draftItem, type RecordItem } from '../../workspace.ts'
import { moveDay, parseDay } from '../../design-system/dates.ts'

// Day offsets use the example workspace's clock, even when the example was opened earlier.
export function sampleWork(today: string) {
  const rows: RecordItem[] = []
  const day = (offset: number) => moveDay(today, offset)
  const timestamp = (offset: number) => parseDay(day(offset)).getTime()
  const updated = timestamp(-1)
  function project(id: string, title: string, owner: string, start: number, target: number) {
    rows.push({
      ...draftItem('project'),
      id,
      title,
      owner,
      start: day(start),
      target: day(target),
      status: 'In Progress',
      updated,
    })
  }
  project('search', 'Search relevance', 'maya', -26, 14)
  project('mobile', 'Mobile checkout', 'leo', -23, 21)
  project('analytics', 'Usage analytics', 'maya', -17, 28)

  function work(
    projectId: string,
    owner: string,
    kind: 'issue' | 'decision' | 'commitment',
    entries: [id: string, title: string, due?: number, finished?: number][],
  ) {
    for (const [id, title, due, finished] of entries) {
      const completedAt = finished == null ? undefined : timestamp(finished)
      rows.push({
        ...draftItem(kind, false, projectId),
        id,
        title,
        owner,
        target: due == null ? '' : day(due),
        status: completedAt ? 'Completed' : due == null ? 'Backlog' : due > 2 ? 'Planned' : 'In Progress',
        updated: completedAt ?? updated,
        completedAt,
        ...(kind === 'commitment' ? { people: ['aria'] } : {}),
      })
    }
  }

  work('migrate', 'leo', 'issue', [
    ['pay-retries', 'Replay failed payment callbacks', -3],
    ['pay-receipts', 'Reconcile duplicate receipts', -1],
    ['pay-routing', 'Move recurring payments to the new provider', 4],
    ['pay-rollback', 'Rehearse regional rollback', 6],
    ['pay-logs', 'Verify capture logs', -2, -2],
    ['pay-refunds', 'Test partial refunds', -5, -5],
    ['pay-token', 'Map legacy payment tokens', -14, -15],
  ])
  work('migrate', 'aria', 'decision', [
    ['pay-cutover', 'Choose the cutover window', -1],
    ['pay-limit', 'Set the initial transaction limit', 2],
  ])
  work('migrate', 'leo', 'commitment', [
    ['pay-audit', 'Send the reconciliation report to Finance', -2],
    ['pay-risk', 'Share the launch checklist with Risk', 3],
  ])

  work('platform', 'maya', 'issue', [
    ['ops-drill', 'Run the database failover drill', 0],
    ['ops-alert', 'Tune queue saturation alerts', 0],
    ['ops-slo', 'Publish the availability target', 2],
    ['ops-cache', 'Load test the cache cluster', 5],
    ['ops-alerts', 'Retire duplicate pager alerts', -1, -1],
    ['ops-trace', 'Trace slow checkout requests', -3, -3],
    ['ops-backup', 'Verify a backup restore', -4, -4],
    ['ops-dash', 'Add regional latency panels', -9, -9],
  ])
  work('platform', 'maya', 'commitment', [
    ['ops-review', 'Share the reliability review with Support', 0],
    ['ops-summary', 'Publish the incident summary', -5, -6],
  ])

  work('search', 'maya', 'issue', [
    ['search-top', 'Review top queries with no results', 0],
    ['search-weight', 'Adjust ranking for exact matches', 2],
    ['search-bench', 'Measure ranking quality on new queries', 6],
    ['search-terms', 'Add product synonyms', -1, -1],
    ['search-typos', 'Test spelling corrections', -2, -2],
    ['search-index', 'Rebuild the staging index', -4, -4],
    ['search-gold', 'Label the evaluation dataset', -6, -6],
    ['search-baseline', 'Capture the ranking baseline', -19, -20],
  ])
  work('search', 'aria', 'decision', [['search-rollout', 'Choose the search experiment audience', 0]])

  work('mobile', 'leo', 'issue', [
    ['mobile-card', 'Handle expired cards', 1],
    ['mobile-wallet', 'Test wallet handoff on iOS', 2],
    ['mobile-return', 'Restore the basket after cancellation', 4],
    ['mobile-review', 'Review checkout accessibility', 7],
    ['mobile-android', 'Verify Android deep links', 10],
    ['mobile-form', 'Prototype the address form', -3, -3],
    ['mobile-events', 'Define checkout analytics events', -12, -13],
  ])
  work('mobile', 'aria', 'decision', [['mobile-beta', 'Confirm beta launch criteria', 5]])

  work('analytics', 'maya', 'issue', [
    ['usage-schema', 'Validate the usage event schema', 3],
    ['usage-bot', 'Filter automated traffic', 8],
    ['usage-export', 'Export the adoption report'],
    ['usage-churn', 'Define inactive account segments'],
    ['usage-time', 'Align reporting time zones'],
    ['usage-audit', 'Audit event coverage', -8, -8],
  ])
  return rows
}
