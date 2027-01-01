import { createContext, useContext, useMemo } from 'react'
import type { RecordItem } from '../../workspace'
import type { Development } from './developmentGraph'
import { example } from './repository'
import { useGitHubResource } from './githubClient'
import { sampleDevelopment } from './sampleFlow'
import { isContributor } from './identity'
import { contributorFlow, sampleEngineering, samplePulls } from './samplePulls'
import { engineeringIndex, type EngineeringIndex } from './engineering'
import { pullFeedIssue, pullQueue } from './personalPulls'

const development = createContext<
  | {
      graph?: Development
      repositories?: import('./knowledgeMap').RepositoryNode[]
      now: number
      readClock: () => number
      syncIssue: string
      index: EngineeringIndex
      feed: ReturnType<typeof useGitHubResource<'/pull-requests'>>
    }
  | undefined
>(undefined)
export const DevelopmentProvider = development.Provider
export const useDevelopment = () => useContext(development)?.graph
export const useEngineering = () => useContext(development)
export const usePullFeed = () => useContext(development)?.feed

// Projects and Insights can reuse the IC navigation feed instead of polling a second time.
export function useWorkspacePulls() {
  const shared = usePullFeed()
  const reuse = isContributor && !!shared
  const local = useGitHubResource('/pull-requests', !reuse)
  return reuse ? shared : local
}

export function useDevelopmentSource(
  items: RecordItem[],
  now: number,
  enabled: boolean,
  readClock: () => number,
  factoryEnabled = false,
) {
  // The IC sidebar needs the same review queue on every route. Keep graph work on demand.
  const feed = useGitHubResource('/pull-requests', enabled || isContributor)
  const { data, offline } = feed
  const syncIssue = example ? '' : pullFeedIssue(data, offline, now, false)
  const pulls = useMemo(() => {
    if (!enabled || example) return
    if (offline || data?.paused || data?.error || !data?.selection?.flow || !data.selection.insights) return
    const selected = new Set(data.selection.repos.map((repo) => repo.toLowerCase()))
    return data.samples.flatMap((s) =>
      selected.has(s.repo.toLowerCase()) ? (s.flow ?? []).map((p) => ({ ...p, repo: s.repo })) : [],
    )
  }, [enabled, offline, data])
  const graph = useMemo(() => {
    if (enabled && example)
      return isContributor ? { pulls: contributorFlow(now), now } : sampleDevelopment(items, now)
    if (pulls || factoryEnabled) return { pulls: pulls ?? [], now }
  }, [items, now, enabled, pulls, factoryEnabled])
  const index = useMemo(() => {
    if (!isContributor || !enabled || syncIssue) return new Map() as EngineeringIndex
    const source = example
      ? [{ ...samplePulls(now)[0], engineering: sampleEngineering(now) }]
      : (data?.samples ?? [])
    const selection = example
      ? { repos: ['span-example/search'], personal: true, engineering: true, flow: true, insights: true }
      : data?.selection
    const personal = pullQueue(selection ?? null, source)
    return engineeringIndex(
      items,
      now,
      graph?.pulls ?? [],
      source,
      [...personal.mine, ...personal.reviews],
      selection,
    )
  }, [enabled, items, graph, now, data, syncIssue])
  return { graph, feed, index, now, readClock, syncIssue }
}
