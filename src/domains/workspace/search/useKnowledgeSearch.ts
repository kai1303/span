import { useMemo } from 'react'
import type { RecordItem } from '../../../workspace'
import { useInfrastructure } from '../../operations/Monitoring'
import { useEngineering } from '../developmentSource'
import { visibleGraph } from '../knowledgeMap'
import { knowledgeIndex } from '../knowledgeIndex'
import { example } from '../repository'
import { useAiSync } from '../useAiSync'
import { knowledgeResults, projectKnowledge, type Graph } from './knowledge'
import type { Criteria } from './operators'
import { useMeili } from './useMeili'

const projections = new WeakMap<Graph, ReturnType<typeof projectKnowledge>>()
function projectionFor(model: Graph) {
  let projection = projections.get(model)
  if (!projection) {
    projection = projectKnowledge(model)
    projections.set(model, projection)
  }
  return projection
}

export function useKnowledgeSearch(
  model: Graph | undefined,
  value: string,
  revision: number,
  related: boolean,
  options: {
    enabled: boolean
    page?: number
    pageSize?: number
    filters?: Criteria
  },
) {
  const projection = useMemo(() => model && projectionFor(model), [model])
  const search = useMeili(value, revision, related, {
    ...options,
    enabled: !!projection && options.enabled,
    warm: !!projection,
    projection,
  })
  const hits = useMemo(() => {
    if (!model || !projection || !options.enabled) return []
    const found = knowledgeResults(
      model,
      projection,
      value,
      search.status === 'ready' ? search.matches : undefined,
    )
    if (search.status === 'ready') return found
    const { nodeType, domain, branch } = options.filters ?? {}
    return found.filter(
      ({ node }) =>
        (!nodeType || node.type.toLowerCase() === nodeType) &&
        (!domain || domain === node.group) &&
        (!branch || branch === node.branch),
    )
  }, [
    model,
    projection,
    value,
    options.enabled,
    options.filters?.nodeType,
    options.filters?.domain,
    options.filters?.branch,
    search.matches,
    search.status,
  ])
  return { ...search, hits }
}

export function useWorkspaceKnowledge(
  items: RecordItem[],
  enabled: boolean,
  q: string,
  revision: number,
  related: boolean,
  onlyGraph: boolean,
  filters?: Criteria,
) {
  const sync = useAiSync((enabled || onlyGraph) && !example)
  const claims = sync.data?.knowledge?.claims
  const live = useInfrastructure()
  const engineering = useEngineering()
  const development = engineering?.graph
  const repositories = engineering?.repositories
  const build = useMemo(knowledgeIndex, [])
  const model = useMemo(
    () =>
      enabled || onlyGraph
        ? visibleGraph(build(items, claims ?? [], live, 'workspace', development, repositories))
        : undefined,
    [enabled, onlyGraph, build, items, claims, live, development, repositories],
  )
  const nodeTypes = useMemo(
    () => (onlyGraph && model ? [...new Set(model.all.map((node) => node.type))].sort() : undefined),
    [onlyGraph, model],
  )
  const search = useKnowledgeSearch(enabled ? model : undefined, q, revision, related, {
    enabled: onlyGraph || !!q.trim(),
    pageSize: onlyGraph ? 50 : 12,
    filters,
  })
  return { ...search, nodeTypes }
}
