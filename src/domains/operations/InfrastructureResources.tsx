import { TwoToneIcon, type TwoToneGlyph } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useMemo, useState } from 'react'
import { ListFilter, ChevronRight } from 'lucide-react'
import { InfrastructurePreview } from './TopologyInspector'
import { Tooltip, Button, Panel, SearchField } from '../../design-system'
import type { RecordItem } from '../../workspace'
import { knowledgeMap, type Entry } from '../workspace/knowledgeMap'
import { infrastructureGraph } from '../workspace/infrastructureGraph'
import type { Topology } from './infrastructure'

const icons: Record<string, TwoToneGlyph> = {
  cluster: workspaceGlyphs.strategy,
  namespace: workspaceGlyphs.layers,
  workload: workspaceGlyphs.projects,
  application: workspaceGlyphs.infrastructure,
  service: workspaceGlyphs.services,
  route: workspaceGlyphs.decisions,
  'cloud resource': workspaceGlyphs.cloud,
  alert: workspaceGlyphs.risks,
}
type Props = {
  items: RecordItem[]
  live: Topology
  catalogOnly: boolean
  investigate: (id: string) => void
}

export function InfrastructureResources({ items, live, catalogOnly, investigate }: Props) {
  const [selected, select] = useState<string>()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [flagged, filter] = useState(false)
  const [query, search] = useState('')
  const model = useMemo(() => knowledgeMap(items, live.claims ?? [], live, 'infrastructure'), [items, live])
  const entries = useMemo(
    () => model.all.filter((e) => (catalogOnly ? e.row?.service : model.infrastructure.has(e.id))),
    [model, catalogOnly],
  )
  const { services: scopes, alerts } = useMemo(() => infrastructureGraph(model, live, true), [model, live])
  const entry = entries.find((e) => e.id === selected)
  const detail = (e: Entry) => {
    const s = scopes.get(e.id)
    return s ? [s.context, s.namespace, s.environment].filter(Boolean).join(' · ') : e.branch
  }
  const title = (e: Entry) =>
    e.type === 'alert' ? (model.infrastructure.get(e.id)?.name ?? e.label) : (e.row?.title ?? e.label)
  const matches = entries.filter(
    (e) =>
      (!flagged || !alerts.size || alerts.has(e.id)) &&
      (title(e) + ' ' + detail(e)).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <div ref={setHost} className="infra-map">
      <Panel className="infra-graph" aria-label="Resources">
        <div className="line infra-find">
          <SearchField
            label="Search resources"
            data-initial
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {!!alerts.size && (
            <Tooltip
              variant="quiet"
              aria-label="Flagged only"
              hint="Flagged only"
              aria-pressed={flagged}
              onClick={() => filter(!flagged)}
            >
              <ListFilter />
            </Tooltip>
          )}
        </div>
        {matches.map((e) => {
          const warning = alerts.has(e.id)
          const glyph = warning ? workspaceGlyphs.risks : (icons[e.type] ?? workspaceGlyphs.knowledge)
          return (
            <Button
              key={e.id}
              className="line infra-row"
              aria-pressed={e.id === selected}
              onClick={() => select(e.id)}
            >
              <TwoToneIcon {...glyph} size="auto" data-warning={warning} />
              <div>
                {title(e)}
                <small>{detail(e)}</small>
              </div>
              <ChevronRight className="end" />
            </Button>
          )
        })}
        {!matches.length && <p>No matching resources.</p>}
      </Panel>
      <InfrastructurePreview
        host={host}
        entry={entry}
        model={model}
        entries={entries}
        scope={entry && scopes.get(entry.id)}
        pick={select}
        investigate={investigate}
      />
    </div>
  )
}
