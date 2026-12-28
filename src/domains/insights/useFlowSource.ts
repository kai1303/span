import { useMemo } from 'react'
import type { RecordItem } from '../../workspace'
import { example } from '../workspace/repository'
import { useGitHubResource } from '../workspace/githubClient'
import { sampleFlow } from '../workspace/sampleFlow'
import type { Transitions } from './flowTypes'

export function useFlowSource(items: RecordItem[], now: number, history?: Transitions) {
  const feed = useGitHubResource('/pull-requests')
  const data = feed.data
  const enabled = example || !!(data?.selection?.flow && data.selection.insights)
  const stale =
    !example &&
    (feed.offline || !!data?.error || !!data?.paused || !data?.synced || now - data.synced * 1000 > 1800000)
  const selected = useMemo(() => new Set(data?.selection?.repos?.map((r) => r.toLowerCase())), [data])
  const input = useMemo(() => {
    if (example) return sampleFlow(items, now, history ?? {})
    const pulls =
      enabled && data
        ? data.samples
            .filter((sample) => selected.has(sample.repo.toLowerCase()))
            .flatMap((s) => s.flow?.map((p) => ({ ...p, repo: s.repo })) ?? [])
        : []
    return { history: history ?? {}, pulls }
  }, [items, history, now, data, enabled, selected])
  return { feed, enabled, stale, input, selected }
}
