import { useMemo, useState } from 'react'
import { GitFork, Network, ListTree, X } from 'lucide-react'
import { Button, EmptyState, Panel, SearchField, Switcher, Tooltip } from '../../../design-system'
import { RadialMap } from '../../../design-system/RadialMap'
import { example } from '../repository'
import type { CodeGraph } from './graph'
import {
  type Model,
  levels,
  graphLevels,
  matching,
  selection,
  destination,
  project,
  trace,
  type Entry,
  type Selection,
} from './projection'
import { EntryList, Inspector } from './Inspector'
import { codeDetail, symbolDiscoveries } from './detail'
import { architectureMap } from './architectureMap'
import type { Architecture } from './understanding'
import { ZoomTrail } from './ZoomTrail'
import { useSourceNavigation } from './useSourceNavigation'
import { callHeadings, callRelation, codeKind } from './codeKind'

export function Explorer({
  graph,
  model,
  repo,
  query,
  architecture,
}: {
  graph: CodeGraph
  model: Model
  repo: string
  query?: string
  architecture?: Architecture
}) {
  const [preferred, show] = useState<'Graph' | 'Explorer'>('Graph')
  const [search, filter] = useState('')
  const [impact, toggle] = useState(false)
  const [history, remember] = useState<Selection[]>([])
  const params = new URLSearchParams(query)
  const current = selection(model, params)
  const { level, scope } = current
  // A hash change may take us back to a node already in the breadcrumb trail.
  const trail = useMemo(() => {
    const index = history.findIndex((step) => step.id === current.id)
    return index < 0 ? history : history.slice(0, index)
  }, [history, current.id])
  const view = level === 'Files' ? 'Explorer' : preferred
  const id =
    current.id ??
    (example && !params.has('level') && !params.has('file') ? model.layers.Modules[0]?.id : undefined)
  const candidate = id ? model.entries.get(id) : undefined
  const selected = candidate?.level === level ? candidate : undefined
  const rows = useMemo(() => matching(model, { level, scope }, search), [model, level, scope, search])
  const entry = selected && (!search || rows.includes(selected)) ? selected : undefined
  const connections = useMemo(() => trace(model, entry), [model, entry])
  const detail = view === 'Graph' && !!entry && !!current.id && !search
  const path = useMemo(
    () => (detail ? [...trail.map((item) => item.id!), entry!.id] : []),
    [detail, trail, entry],
  )
  const concepts = useMemo(() => architecture && architectureMap(architecture, model), [architecture, model])
  const peers = detail && entry?.symbol && !impact ? concepts?.modelsBySymbol.get(entry.symbol.id) : undefined
  const map = useMemo(() => {
    if (!detail || !entry) return project(model, rows, entry, connections, impact)
    const local = codeDetail(model, entry, impact, connections)
    return peers && concepts ? symbolDiscoveries(local, concepts, entry.id, peers) : local
  }, [detail, model, rows, entry, connections, impact, peers, concepts])
  const gaps = useMemo(() => {
    const count = graph.files.filter((file) => file.partial).length
    const unresolved = graph.files.reduce((n, file) => n + file.unresolved, 0)
    return [
      graph.skipped && graph.skipped + ' skipped files',
      count && count + ' partial files',
      unresolved && unresolved + ' unresolved imports',
      graph.partialOwners && 'partial CODEOWNERS',
    ]
      .filter(Boolean)
      .join(' · ')
  }, [graph])
  function go(next: Selection) {
    filter('')
    location.hash = destination(repo, next)
  }
  function clearScope() {
    remember([])
    toggle(false)
    go({ level })
  }
  function jump(depth: number) {
    toggle(false)
    if (!depth) {
      remember([])
      const first = trail[0] ?? current
      go({ level: first.level, scope: first.scope })
    } else {
      const target = trail[depth - 1]
      if (target) {
        remember(trail.slice(0, depth - 1))
        go(target)
      }
    }
  }
  function pick(next?: string) {
    if (!next) {
      jump(0)
      return
    }
    if (next === current.id) return
    if (peers?.includes(Number(next)) && architecture) {
      location.hash =
        '#/code-intelligence?' +
        new URLSearchParams({ repo, level: 'Architecture', model: architecture.nodes[Number(next)].name })
      return
    }
    const earlier = trail.findIndex((item) => item.id === next)
    if (earlier >= 0) {
      jump(earlier + 1)
      return
    }
    if (detail) remember([...trail, current])
    const target = model.entries.get(next)!
    toggle(false)
    go({ level: target.level, id: next, scope: level === target.level ? scope : undefined })
  }
  const source = useSourceNavigation(entry?.id, (id) => {
    // A list or search selection also becomes the caller in the graph trail.
    if (!detail && current.id) remember([...trail, current])
    show('Graph')
    pick(id)
  })
  function changeView(next: 'Graph' | 'Explorer') {
    if (next === 'Graph' && level === 'Files') {
      if (entry?.children.length) drill(entry, 'Symbols')
      else go({ level: 'Modules', id: scope })
    }
    show(next)
  }
  function drill(row: Entry, target: 'Symbols' | 'Files') {
    remember([...trail, { level, id: row.id, scope }])
    toggle(false)
    if (target === 'Files') show('Explorer')
    go({ level: target, scope: row.id })
  }
  function inspect(target: string) {
    pick(target)
    toggle(true)
    show('Graph')
  }
  if (!graph.files.length) return <EmptyState>No supported source files found at this commit.</EmptyState>
  return (
    <>
      <div className="line cg-toolbar">
        <Switcher
          fit
          label="Code view"
          options={['Graph', 'Explorer'] as const}
          value={view}
          onChange={changeView}
          icon={(name) => (name === 'Graph' ? <Network /> : <ListTree />)}
        />
        <Switcher
          fit
          label="Code level"
          options={view === 'Graph' ? graphLevels : levels}
          value={level}
          onChange={(value) => {
            toggle(false)
            remember([])
            go({ level: value })
          }}
        />
        <SearchField
          label="Search code"
          placeholder={'Search ' + level.toLowerCase() + ' or owners'}
          value={search}
          onChange={(event) => filter(event.target.value)}
        />
      </div>
      {scope && (
        <div className="line cg-scope">
          <Button variant="quiet" onClick={clearScope}>
            All {level.toLowerCase()}
          </Button>
          <span>/</span>
          {view === 'Graph' && model.entries.get(scope)?.file
            ? model.names.get(model.entries.get(scope)!.folder) + ' · Selected file'
            : (model.entries.get(scope)?.name ?? 'Missing selection')}
          <Tooltip variant="quiet" aria-label="Clear scope" hint="Clear scope" onClick={clearScope}>
            <X />
          </Tooltip>
        </div>
      )}
      {!!id && !selected && <small role="status">The selected item is missing from this commit.</small>}
      <ZoomTrail path={path} jump={jump} label={(key) => model.entries.get(key)?.name ?? 'Unknown'} />
      <div
        className="cg-stage"
        data-symbol={!!entry?.symbol && view === 'Graph' && !impact}
        data-inspector={!!entry}
      >
        <div className="cg-main" ref={source.chart} tabIndex={-1}>
          {!rows.length ? (
            <EmptyState variant="page">
              {search
                ? 'No matches. Try another name or owner.'
                : 'No ' + level.toLowerCase() + ' in this scope.'}
            </EmptyState>
          ) : view === 'Graph' ? (
            <RadialMap
              {...source.layout}
              flowKind={(id) => codeKind(model.entries.get(id), architecture?.nodes[Number(id)])}
              nodes={map.nodes}
              links={map.links}
              emphasis={map.emphasis}
              keepOverview
              freeLayoutLabel="Network"
              label="Repository graph"
              selected={entry?.id}
              onSelect={pick}
              detailDepth={path.length}
              detailSankey={!impact && (entry?.symbol && !peers ? callHeadings : true)}
              onInspect={pick}
              onPreviousNode={path.length ? () => jump(path.length - 1) : undefined}
              onBranchSelect={(group, label) => {
                const row = map.nodes.find((n) => n.group === group && n.branch === label)
                if (row) pick(row.id)
              }}
              nodeActions={(key) =>
                peers?.includes(Number(key))
                  ? []
                  : [
                      {
                        label: 'Show impact',
                        icon: <GitFork />,
                        run: () => {
                          inspect(key)
                        },
                      },
                    ]
              }
              renderHint={(key) => {
                const row = model.entries.get(key)
                const concept = architecture?.nodes[Number(key)]
                if (concept)
                  return (
                    <div className="cg-hint">
                      <strong>{concept.name}</strong>
                      <small>Domain model · {concept.confirmed ? 'Confirmed' : 'Inferred'}</small>
                    </div>
                  )
                return (
                  row && (
                    <div className="cg-hint">
                      <strong>{row.name}</strong>
                      <small>
                        {row.symbol
                          ? model.names.get(row.folder) + ' · ' + codeKind(row)?.label
                          : (model.members.get(row.id)?.length ?? 0) + ' symbols'}
                      </small>
                      {entry?.symbol && <small>{callRelation(entry, row)}</small>}
                    </div>
                  )
                )
              }}
            />
          ) : (
            <Panel aria-label="Code explorer" className="cg-list">
              <EntryList
                key={level + scope + search}
                rows={rows}
                model={model}
                selected={entry?.id ?? ''}
                pick={(target) => pick(target)}
              />
            </Panel>
          )}
        </div>
        {entry && (
          <Inspector
            repo={repo}
            commit={graph.commit}
            key={entry.id}
            {...{ entry, model, connections, impact, toggle, drill }}
            pick={pick}
            interaction={source.inspector}
            close={() => pick()}
          />
        )}
      </div>
      <div className="line cg-stats">
        <small>HEAD · {graph.commit.slice(0, 8)}</small>
        <small>
          {view === 'Graph' && map.total > map.nodes.length
            ? map.nodes.length + ' of ' + map.total
            : detail
              ? map.nodes.length
              : rows.length}{' '}
          {detail ? 'nodes' : level.toLowerCase()}
          {view === 'Graph' ? ' · ' + map.links.length + ' visible connections' : ''}
        </small>
        {view === 'Graph' && map.total > map.nodes.length && (
          <Button variant="quiet" onClick={() => show('Explorer')}>
            See all in Explorer
          </Button>
        )}
      </div>
      <small className="cg-note">
        Modules are inferred from project structure. Static analysis of committed files. Dynamic calls,
        aliases and external packages may be missing. Impact shows possible dependencies.
        {gaps && ' Partial coverage · ' + gaps}
      </small>
    </>
  )
}
