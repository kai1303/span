import { useMemo } from 'react'
import type { RecordItem } from '../../workspace'
import { usePullFeed } from './developmentSource'
import { pullFeedIssue, pullQueue, waitingOn } from './personalPulls'
import { samplePulls } from './samplePulls'
import { example } from './repository'

export function usePersonalWork(items: RecordItem[], now: number) {
  const feed = usePullFeed()
  const data = feed?.data
  const issue = example ? '' : pullFeedIssue(data, !!feed?.offline, now)
  const queue = useMemo(() => {
    if (issue) return pullQueue(null, [])
    if (example) {
      const samples = samplePulls(now)
      return pullQueue({ repos: samples.map((s) => s.repo), personal: true }, samples)
    }
    return pullQueue(data?.selection ?? null, data?.samples ?? [])
  }, [data, issue, now])
  const waiting = useMemo(() => waitingOn(items), [items])
  const tracked = new Map(
    waiting.flatMap((row) => (row.labels ?? []).map((label) => [label.trim().toLowerCase(), row] as const)),
  )
  const approvals = queue.approvals.filter((p) => !tracked.has(p.key.toLowerCase()))
  return {
    ...queue,
    approvals,
    waiting,
    waitingCount: waiting.length + approvals.length,
    tracked,
    issue,
    synced: data?.synced,
  }
}
