import { knowledgeIndex } from '../knowledgeIndex'
import { useDevelopment } from '../developmentSource'
import { askGroup, askNode, type AskGraph } from '../graphQuestion'
import { useInfrastructure } from '../../operations/Monitoring'
import { useCallback, useMemo, useState } from 'react'
import type { MotionValue } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, Panel, Switcher } from '../../../design-system/primitives'
import { RadialMap } from '../../../design-system/RadialMap'
import { mapWindow, visibleGraph } from '../knowledgeMap'
import { graphNodes, graphFocus } from '../knowledgePresentation'
import type { Claim } from '../knowledge'
import type { RecordItem } from '../../../workspace'
import type { exposurePaths } from './management'
import { ImpactMap } from './ImpactMap'
import './home-graph.css'

type Props = {
  items: RecordItem[]
  claims?: Claim[]
  askGraph?: AskGraph
  alerts: Map<string, string>
  preview: MotionValue<readonly string[]>
  flow: ReturnType<typeof exposurePaths>
  open: (row: RecordItem) => void
  inspect: (id: string) => void
}
export function HomeGraph({
  items,
  claims,
  alerts: priorities,
  flow,
  open,
  inspect,
  preview,
  askGraph,
}: Props) {
  const [view, show] = useState<'Graph' | 'Impact'>('Graph')
  const [selected, select] = useState<string>()
  const [section, focus] = useState<{ group: string; label: string }>()
  const live = useInfrastructure()
  const development = useDevelopment()
  const alerts = useMemo(() => {
    const flags = new Map(priorities)
    if (live.environment === 'Production')
      for (const row of live.observations)
        if (row.unhealthy && !flags.has(row.service)) flags.set(row.service, row.source + ' · ' + row.text)
    return flags
  }, [priorities, live])
  const project = useMemo(knowledgeIndex, [])
  const model = useMemo(
    () => visibleGraph(project(items, claims ?? [], live, 'workspace', development)),
    [project, items, live, claims, development],
  )
  const entry = model.entries.get(selected ?? '')
  const map = useMemo(() => {
    const { nodes, links } = mapWindow(model, model.all, entry?.id, [...alerts.keys()])
    return { nodes: graphNodes(nodes), links, count: nodes.filter((n) => alerts.has(n.id)).length }
  }, [model, entry, alerts])
  const projection = useMemo(() => {
    if (section) {
      const ids = map.nodes
        .filter((n) => n.group === section.group && n.branch === section.label)
        .map((n) => n.id)
      if (ids.length) return { title: section.label, ids, relations: new Map<string, string>() }
    }
    return graphFocus(model, entry)
  }, [section, entry, model, map])
  const pick = useCallback((id?: string) => {
    focus(undefined)
    select(id)
  }, [])
  const branch = useCallback((group: string, label: string) => {
    select(undefined)
    focus({ group, label })
  }, [])
  function nodeActions(id: string) {
    const node = model.entries.get(id)!
    const { row } = node
    const actions = askGraph ? [askNode(askGraph, node)] : []
    if (row) actions.push({ label: 'Open record', icon: <ArrowUpRight />, run: () => open(row) })
    return actions
  }
  const impact = !!flow.paths.length && view === 'Impact'
  const record = entry?.row
  if (!map.nodes.length) return null
  return (
    <Panel className="mg-graph" aria-label="Knowledge graph">
      <div className="line mg-label">
        {flow.paths.length ? (
          <Switcher
            fit
            label="Relationship view"
            options={['Graph', 'Impact'] as const}
            value={view}
            onChange={show}
          />
        ) : (
          <h3>Graph</h3>
        )}
        {!impact && (
          <small role="status" className="mg-alert-count" data-active={map.count > 0}>
            {map.count} {map.count === 1 ? 'flagged node' : 'flagged nodes'}
          </small>
        )}
        <Anchor className="quiet end" href="#/knowledge" aria-label="Open Knowledge">
          <span>Knowledge</span>
          <ArrowUpRight />
        </Anchor>
      </div>
      {impact ? (
        <ImpactMap {...{ flow, items, open, inspect }} />
      ) : (
        <>
          <div className="mg-canvas">
            <RadialMap
              nodes={map.nodes}
              links={map.links}
              ambient
              attention={alerts}
              preview={preview}
              flow={projection}
              label="Workspace knowledge"
              selected={entry?.id}
              onSelect={pick}
              nodeActions={nodeActions}
              groupActions={(group, label) => {
                if (label) {
                  const members = model.all.filter((e) => e.group === group && e.branch === label)
                  if (members.length === 1) return nodeActions(members[0].id)
                }
                return askGraph ? [askGroup(askGraph, group, label)] : []
              }}
              onBranchSelect={branch}
            />
          </div>
          {entry ? (
            <div className="line mg-selected">
              {record ? (
                <Button className="clip" variant="quiet" onClick={() => open(record)}>
                  <span className="clip">{entry.label}</span>
                  <ArrowUpRight />
                </Button>
              ) : (
                <span className="clip">{entry.label}</span>
              )}
              <small>{alerts.get(entry.id) ?? entry.type}</small>
            </div>
          ) : (
            map.nodes.length < model.all.length && (
              <small>
                Showing {map.nodes.length} of {model.all.length} nodes
              </small>
            )
          )}
        </>
      )}
    </Panel>
  )
}
