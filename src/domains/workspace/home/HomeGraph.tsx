import { useCallback, useMemo, useState } from 'react'
import type { MotionValue } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { Anchor, Button, Panel, Switcher } from '../../../design-system/primitives'
import { RadialMap } from '../../../design-system/RadialMap'
import { knowledgeMap, mapWindow } from '../knowledgeMap'
import { graphNodes, graphFocus } from '../knowledgePresentation'
import type { Claim } from '../knowledge'
import type { RecordItem } from '../../../workspace'
import type { exposurePaths } from './management'
import { ImpactMap } from './ImpactMap'
import './home-graph.css'

type Props = {
  items: RecordItem[]
  claims?: Claim[]
  alerts: Map<string, string>
  preview: MotionValue<readonly string[]>
  flow: ReturnType<typeof exposurePaths>
  open: (row: RecordItem) => void
  inspect: (id: string) => void
}
export function HomeGraph({ items, claims, alerts, flow, open, inspect, preview }: Props) {
  const [view, show] = useState<'Graph' | 'Impact'>('Graph')
  const [selected, select] = useState<string>()
  const [section, focus] = useState<{ group: string; label: string }>()
  const model = useMemo(() => knowledgeMap(items, claims ?? []), [items, claims])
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
