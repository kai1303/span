import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { Glyph } from '../../controls/Status'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useKnowledgeSearch } from './search/useKnowledgeSearch'
import { knowledgeIndex } from './knowledgeIndex'
import { useEngineering } from './developmentSource'
import { askGroup, askNode, type AskGraph, type GraphGroup } from './graphQuestion'
import { InfrastructureFilters } from '../operations/InfrastructureFilters'
import {
  incidentGraphLink,
  infrastructureLink,
  infrastructureScope,
  knowledgeTopologyLink,
  nameOf,
} from '../operations/infrastructureScope'
import { InfrastructurePreview } from '../operations/TopologyInspector'
import { infrastructureGraph } from './infrastructureGraph'
import { RecoveryChecks } from '../operations/RecoveryChecks'
import { useInfrastructure } from '../operations/Monitoring'
import { lessonResults, useEvidence } from '../factory/lesson'
import { reportLabel } from '../factory/knowledge'
import { useReadingView } from '../../readingView'
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useState, useRef, type Ref } from 'react'
import { AnimatePresence, motion, useMotionValue } from 'motion/react'
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Network,
  RefreshCw,
  Route,
  Siren,
  SlidersHorizontal,
  Target,
  X,
} from 'lucide-react'
import {
  LoadingIndicator,
  Anchor,
  Button,
  EmptyState,
  Field,
  Toggle,
  Notice,
  Panel,
  Popover,
  ProgressBar,
  SearchField,
  Select,
  Tooltip,
  TooltipLink,
} from '../../design-system/primitives'
import { ViewTabs } from '../../design-system/Views'
import { useControlMotion } from '../../design-system/motion'
import { SpanLoading } from '../../design-system/SpanLoading'
import { RadialMap } from '../../design-system/RadialMap'
import type { NodeAction } from '../../design-system/useNodeMenu'
import { parseDay } from '../../design-system/dates'
import { hasWorkflow } from '../../collections/filters'
import type { SummaryProps } from '../contracts'
import { validity } from './knowledge'
import {
  followNode,
  graphFocus,
  graphLinkCounts,
  graphNodes,
  overviewPriority,
  previousNode,
  sectorColors,
  visibleSelection,
  type GraphSelection,
} from './knowledgePresentation'
import { personalGraph, privateMatches } from './personalGraph'
import { checkoutNodeId, domains, knowledgeMap, mapWindow, visibleGraph, type Entry } from './knowledgeMap'
import { example } from './repository'
import { personalKnowledgeReview } from './identity'
import { useAiSync } from './useAiSync'
import { causeForNode, impactForNode, incidentTrace } from './incidentTrace'
import { KnowledgeTrace } from './TracePanel'
import { traceGraph, type Trace } from './knowledgeTrace'
import { KnowledgeOntology } from './KnowledgeOntology'
import { knowledgeQuality } from './qualityChecks'
import { ConfidenceDetail } from './KnowledgeCoverage'
import { KnowledgeQuality } from './KnowledgeQuality'
import { KnowledgeReview } from './KnowledgeReview'
import { IntegrationLogo } from './IntegrationLogo'
import './ai-sync.css'
import './knowledge-page.css'

const pageSize = 100
const views = ['Graph', 'Explorer', 'Review', 'Ontology', 'Quality'] as const
const viewGlyphs = {
  Graph: workspaceGlyphs.knowledge,
  Explorer: workspaceGlyphs.explorer,
  Review: workspaceGlyphs.completed,
  Ontology: workspaceGlyphs.ontology,
  Quality: workspaceGlyphs.quality,
}
function glyph(entry: Entry) {
  if (entry.claim && entry.claim.app !== 'documents') return <IntegrationLogo id={entry.claim.app} />
  if (entry.row) return <Glyph item={entry.row} />
  return <TwoToneIcon {...(entry.claim ? workspaceGlyphs.documents : workspaceGlyphs.knowledge)} size={16} />
}

type Props = Pick<SummaryProps, 'items' | 'open' | 'today' | 'go'> & {
  hiring?: import('../hiring/graphReferences').HiringReference[]
  revision: number
  initialNode?: string
  initialReview?: boolean
  askGraph?: AskGraph
  incidentId?: string
  embedded?: boolean
  topologyQuery?: string
  now: number
}
export function KnowledgePage({
  embedded = false,
  revision,
  initialNode,
  initialReview,
  hiring,
  go,
  items,
  open,
  askGraph,
  today,
  incidentId,
  topologyQuery,
  now,
}: Props) {
  const sync = useAiSync(!example)
  const knowledge = sync.data?.knowledge
  const [reviewId, reviewLink] = useState<string>()
  const [footer, setFooter] = useState<HTMLDivElement | null>(null)
  const [trace, traceTo] = useState<Trace>()
  const [view, show] = useState<(typeof views)[number]>(initialReview ? 'Review' : 'Graph')
  const [query, search] = useState('')
  const [offset, setOffset] = useState(0)
  const [explorerGroup, setExplorerGroup] = useState<GraphGroup>()
  const [domain, setDomain] = useState('')
  const topology = topologyQuery !== undefined
  const filter = topology ? 'Infrastructure' : domain
  function restrict(value: string) {
    if (embedded) return
    setExplorerGroup(undefined)
    setOffset(0)
    setDomain(value === 'Infrastructure' ? '' : value)
    if (value === 'Infrastructure') location.hash = knowledgeTopologyLink()
    else if (topology) location.hash = '#/knowledge'
  }
  const host = useRef<HTMLDivElement>(null)
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null)
  const trigger = useRef<SVGElement | null>(null)
  const status = useRef<(id?: string) => void>(null)
  const [highlighted, highlightIncident] = useState<string>()
  const [selection, setSelection] = useState<GraphSelection>({
    id: initialNode,
    pending: !!initialNode,
    history: [],
  })
  const [section, setSection] = useState<{ group: string; label: string }>()
  function select(id?: string) {
    commit(view === 'Graph' && !trace ? followNode(selection, id) : { id, history: [] })
  }
  function commit(next: GraphSelection) {
    const { id } = next
    if ((topology || incidentId) && id && document.activeElement instanceof SVGElement)
      trigger.current = document.activeElement
    if (!id && trigger.current?.isConnected && document.activeElement?.closest('dialog, .ds-radial-controls'))
      trigger.current.focus({ preventScroll: true })
    if (!id) trigger.current = null
    setSection(undefined)
    setSelection(next)
    highlight(undefined)
  }
  const { reduced, update } = useControlMotion()
  const live = useInfrastructure()
  const engineering = useEngineering()
  const development = engineering?.graph
  const repositories = topology ? undefined : engineering?.repositories
  // Wait for the first snapshot of each enabled feed. Later polls must not unmount the map.
  const [graphOpened, setGraphOpened] = useState(false)
  const loadingGraph =
    !graphOpened &&
    !example &&
    ((!sync.data && !sync.error) ||
      live.status === 'loading' ||
      (engineering && !engineering.feed.data && !engineering.feed.offline) ||
      (engineering && !topology && repositories === undefined))
  useLayoutEffect(() => {
    if (view === 'Graph' && !loadingGraph) setGraphOpened(true)
  }, [view, loadingGraph])
  const scope = useMemo(() => infrastructureScope(live, topologyQuery), [live, topologyQuery])
  const project = useMemo(knowledgeIndex, [])
  const complete = useMemo(
    () =>
      project(
        items,
        knowledge?.claims ?? [],
        topology ? scope.filtered : live,
        topology ? 'infrastructure' : 'workspace',
        development,
        repositories,
      ),
    [project, items, live, knowledge?.claims, scope, topology, development, repositories],
  )
  const indexed = useMemo(() => visibleGraph(complete), [complete])
  const personal = useMemo(
    () => (topology || embedded ? complete : personalGraph(complete, items, hiring)),
    [complete, items, hiring, topology, embedded],
  )
  const model = useMemo(
    () => (personal === complete ? indexed : visibleGraph(personal)),
    [personal, complete, indexed],
  )
  const infra = useMemo(
    () =>
      topology
        ? infrastructureGraph(
            model,
            scope.filtered,
            !!(scope.key || scope.environment),
            example && !scope.all.length,
            now,
          )
        : undefined,
    [model, scope, topology, now],
  )
  const groups = useMemo(() => {
    const present = new Set<Entry['group']>()
    for (const node of model.all) present.add(node.group)
    if (topology || scope.all.length) present.add('Infrastructure')
    return domains.filter((domain) => present.has(domain))
  }, [model, scope.all.length, topology])
  const activeFilter = groups.some((d) => d === filter) ? filter : ''
  const result = useMemo(() => trace && traceGraph(model, trace), [model, trace])
  // Review and Ontology can still open a citation without putting it on the ring.
  const entries = (view === 'Explorer' ? personal : model).entries
  const selectedEntry = selection.id ? entries.get(selection.id) : undefined
  useLayoutEffect(() => {
    setSelection((current) => visibleSelection(current, entries))
  }, [entries, selection.id])
  // Preserve the selected record on Explorer handoffs, but never carry a trail
  // into another view or a different set of filters.
  const tracing = !!trace
  useLayoutEffect(() => {
    setSelection((current) => (current.history.length ? { id: current.id, history: [] } : current))
  }, [view, tracing, query, activeFilter, topologyQuery, incidentId])
  const entry = trace ? undefined : selectedEntry
  function openAction(node: Entry) {
    if (node.privateKind === 'candidate') return () => go('hiring/' + node.id)
    if (node.privateKind === 'position') return () => go('hiring/position/' + node.id)
    const row = node.privateKind
      ? items.find((r) => r.id === node.id && r.kind === node.privateKind)
      : node.row
    return row && (() => open(row))
  }
  const openSelected = entry && openAction(entry)
  function pick(id?: string) {
    if (!trace && id) {
      const row = model.entries.get(id)?.row
      if (row?.incident && model.entries.get(row.incident.serviceId)?.row?.service) {
        select()
        search('')
        show('Graph')
        if (incidentId !== id)
          location.hash = topology
            ? incidentGraphLink(id, scope.key, scope.environment, embedded)
            : '#/knowledge?incident=' + encodeURIComponent(id)
        return
      }
    }
    if (!trace) return select(id)
    if (!id || model.entries.get(id)?.claim) return
    traceTo(
      trace.mode === 'Impact' || !result?.from || result.from.id === id
        ? { ...trace, from: id, to: undefined }
        : { ...trace, to: id },
    )
  }
  function toggleTrace() {
    setSection(undefined)
    highlight(undefined)
    traceTo(
      trace
        ? undefined
        : { mode: 'Path', from: selectedEntry?.claim ? undefined : selectedEntry?.id, people: true },
    )
  }
  const investigation = useMemo(
    () =>
      incidentId && view === 'Graph' && !trace && !section && !query && (!activeFilter || topology)
        ? incidentTrace(model, items, topology ? scope.filtered : live, incidentId, now)
        : undefined,
    [incidentId, view, trace, section, query, activeFilter, model, items, live, now, scope, topology],
  )
  const incident = entry ? undefined : investigation
  const rootCause = causeForNode(investigation, entry?.id)
  const impact = impactForNode(investigation, entry?.id)
  const emphasis = incident ?? result
  const servicePreview = useMotionValue<readonly string[]>([])
  const primaryIsLead = incident && incident.root === incident.suspect.id
  const impactCount = (incident?.affected.length ?? 0) + (primaryIsLead ? 1 : 0)
  const impactLabel =
    impactCount +
    (primaryIsLead ? ' affected' : ' downstream') +
    (impactCount === 1 ? ' service' : ' services')
  const cause = incident?.confirmed?.id ?? (incident?.lead ? incident.suspect.id : undefined)
  const incidentKeys = incident
    ? [
        ...new Set([incident.confirmed?.id, incident.suspect.id, incident.resource, ...incident.affected]),
      ].filter((key): key is string => !!key)
    : []
  // Ordinary hover updates only the status line, not the page, map or reading view.
  const highlight = useCallback(
    (id?: string) => {
      status.current?.(id)
      if (incident || !id) highlightIncident(id)
    },
    [incident],
  )
  const [related, setRelated] = useState(false)
  const searching = !!query.trim() && !trace && (view === 'Graph' || view === 'Explorer')
  const exploring = view === 'Explorer'
  const filterDomain = explorerGroup?.domain ?? activeFilter
  const filterSummary = [!embedded && filterDomain, related && 'Related results on']
    .filter(Boolean)
    .join(', ')
  const searchModel = useMemo(
    () => (infra ? { ...indexed, all: indexed.all.filter((e) => infra.ids.has(e.id)) } : indexed),
    [indexed, infra],
  )
  const kb = useKnowledgeSearch(
    !trace && (view === 'Graph' || exploring) ? searchModel : undefined,
    query,
    revision,
    related,
    {
      enabled: searching,
      page: exploring ? 1 + Math.floor(offset / pageSize) : 1,
      pageSize: exploring ? pageSize : 180,
      filters: {
        domain: explorerGroup?.domain ?? (infra ? undefined : activeFilter),
        branch: explorerGroup?.branch,
      },
    },
  )
  const local = useMemo(
    () =>
      searching && model !== indexed
        ? privateMatches(model.all, query, filterDomain, explorerGroup?.branch)
        : [],
    [searching, model, indexed, query, filterDomain, explorerGroup],
  )
  const matches = useMemo(() => {
    if (trace) return model.all
    const found = searching ? kb.hits.map((hit) => hit.node) : model.all
    if (searching && local.length) {
      if (exploring && kb.status === 'ready') {
        const start = offset - (kb.total ?? 0)
        found.push(...local.slice(Math.max(0, start), Math.max(0, start + pageSize)))
      } else found.push(...local)
    }
    if (view === 'Explorer' && explorerGroup)
      return found.filter(
        (e) =>
          e.group === explorerGroup.domain &&
          (!explorerGroup.branch || e.branch === explorerGroup.branch) &&
          (!infra || infra.ids.has(e.id)),
      )
    if (!infra && !activeFilter) return found
    return found.filter((e) =>
      infra ? infra.ids.has(e.id) || investigation?.ids.has(e.id) : !activeFilter || activeFilter === e.group,
    )
  }, [
    model,
    searching,
    kb.hits,
    kb.status,
    kb.total,
    local,
    offset,
    exploring,
    activeFilter,
    trace,
    infra,
    investigation,
    view,
    explorerGroup,
  ])
  useLayoutEffect(() => {
    if (view === 'Graph' && !kb.pending && !matches.length && selection.id && !selection.pending)
      setSelection({ history: [] })
  }, [view, kb.pending, matches.length, selection.id, selection.pending])
  // Opening a graph node in Explorer must land on its page even if the
  // current search or a sync moved it beyond the first hundred matches.
  const total = kb.total === undefined ? matches.length : kb.total + local.length
  const remotePage = exploring && kb.status === 'ready'
  const selectedIndex = exploring && entry ? matches.indexOf(entry) : -1
  const first = remotePage
    ? offset
    : Math.max(
        0,
        Math.floor(Math.min(selectedIndex >= 0 ? selectedIndex : offset, matches.length - 1) / pageSize) *
          pageSize,
      )
  const last = Math.min(total, first + pageSize)
  useLayoutEffect(() => {
    if (remotePage && offset > 0 && offset >= total) setOffset(0)
  }, [remotePage, offset, total])
  useLayoutEffect(() => {
    if (selectedIndex < 0) return
    setOffset(first)
    host.current?.querySelector('.kg-row[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [first, selectedIndex])
  function turnPage(start: number) {
    select()
    setOffset(start)
  }
  // Keep the same overview while following links. Expand filtered results on demand.
  const priority = useMemo(
    () =>
      infra && !trace
        ? matches.filter((e) => infra.alerts.has(e.id)).map((e) => e.id)
        : overviewPriority(model, matches),
    [model, matches, infra, trace],
  )
  const overview = useMemo(() => mapWindow(model, matches, undefined, priority), [model, matches, priority])
  const expand =
    entry && (matches.length !== model.all.length || overview.nodes.length < model.all.length)
      ? entry.id
      : undefined
  const map = useMemo(() => {
    const { nodes, links } =
      emphasis && overview.nodes.length < matches.length
        ? mapWindow(model, matches, undefined, [...emphasis.ids], Math.max(180, incident?.ids.size ?? 0))
        : expand
          ? mapWindow(model, matches, expand, priority)
          : overview
    return { nodes: graphNodes(nodes), links }
  }, [matches, model, overview, expand, priority, emphasis, incident])
  const linkCounts = useMemo(() => graphLinkCounts(map.links), [map.links])
  const sectionNodes = useMemo(
    () => section && map.nodes.filter((n) => n.group === section.group && n.branch === section.label),
    [section, map.nodes],
  )
  const flow = useMemo(() => {
    if (section && sectionNodes?.length)
      return {
        title: section.label,
        ids: sectionNodes.map((n) => n.id),
        relations: new Map<string, string>(),
      }
    return graphFocus(model, entry)
  }, [entry, section, sectionNodes, model])
  function preview(id: string, compact = false) {
    const { row, claim, type, factorySummary, lesson } = model.entries.get(id)!
    const count = model.neighbors.get(id)!.length
    const owner = row?.owner && model.entries.get(row.owner)?.label
    const summary = claim
      ? '“' + claim.quote + '”'
      : row?.kind === 'person' || row?.kind === 'stakeholder'
        ? row.role
        : factorySummary || row?.summary || row?.body
    const nearby = compact && !summary ? model.neighbors.get(id)?.slice(0, 2) : undefined
    const status = row && hasWorkflow(row.kind) ? row.status : undefined
    const due = row?.target && parseDay(row.target)
    const when =
      due && Number.isFinite(due.getTime())
        ? due.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
        : undefined
    return (
      <div className="kg-facts">
        <div className="kg-kind">
          <span className="clip">{claim?.title ?? type}</span>
          {status && (
            <span className="kg-state" data-status={status}>
              {status}
            </span>
          )}
        </div>
        {summary && <p>{summary.slice(0, 320)}</p>}
        {lesson && (
          <span className="kg-hint-line">
            <small>Created by</small>
            <span>{model.entries.get(lesson.creator)?.label}</span>
          </span>
        )}
        {lesson && (
          <span className="kg-hint-line">
            <small>Results</small>
            <span>{lesson.consumers.size ? lessonResults(lesson.consumers) : 'No reported use'}</span>
          </span>
        )}
        {lesson && lesson.comparisons.size === 1 && (
          <span className="kg-hint-line">
            <small>Comparison</small>
            <span>{lesson.comparisons.values().next().value?.summary}</span>
          </span>
        )}
        {nearby?.map((n, i) => (
          <span className="kg-hint-line" key={i}>
            <small>{n.label}</small>
            <span>{model.entries.get(n.id)?.label}</span>
          </span>
        ))}
        <div className="kg-attribution">
          {owner && (
            <span className="clip" aria-label={'Owner ' + owner}>
              <TwoToneIcon {...workspaceGlyphs.person} size="auto" />
              {owner}
            </span>
          )}
          {when && (
            <span>
              <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
              Due {when}
            </span>
          )}
          {(!owner || !when) && (
            <span>
              <TwoToneIcon {...workspaceGlyphs.link} size="auto" />
              {count === 1 ? '1 link' : count + ' links'}
            </span>
          )}
        </div>
      </div>
    )
  }
  function nodeHint(id: string) {
    const item = model.entries.get(id)
    if (!item) return null
    const icon = glyph(item)
    const resource = !incident && infra && model.infrastructure.get(id)
    if (resource) {
      const signal = infra.signals.get(id)
      const context = [resource.cluster, resource.namespace, resource.environment].filter(
        (part) => part && part !== resource.name,
      )
      return (
        <>
          <span className="kg-hint-title">
            {icon}
            <strong>{resource.name}</strong>
          </span>
          <span className="kg-hint-role">
            {[item.row?.service ? 'Service' : item.branch, ...context].join(' · ')}
          </span>
          {signal && (
            <span className="kg-hint-line">
              <small>{signal.source}</small>
              <span style={{ color: signal.unhealthy ? 'var(--negative)' : undefined }}>{signal.text}</span>
            </span>
          )}
        </>
      )
    }
    const trace = incident?.ids.has(id) ? incident : undefined
    const signals = trace?.signals.get(id) ?? []
    const related = trace
      ? [...trace.links].filter(
          (link) =>
            link.to === id || (link.from === id && !(link.observation && signals.includes(link.observation))),
        )
      : []
    const role = id === trace?.resource && !trace.confirmed ? 'Cloud resource' : trace?.descriptions.get(id)
    return (
      <>
        <span className="kg-hint-title">
          {icon}
          <strong>{trace?.labels.get(id) ?? item.label}</strong>
        </span>
        {trace ? (
          <>
            <span className="kg-hint-role" style={{ color: trace.colors.get(id) }}>
              {role}
              {example && <small>Simulated</small>}
            </span>
            {signals.slice(0, 3).map((signal, index) => (
              <span className="kg-hint-line" key={index}>
                <small>{signal.source}</small>
                <span>
                  {signal.kind === 'cloud' && id !== trace.resource && signal.name ? signal.name + ' · ' : ''}
                  {signal.text}
                </span>
              </span>
            ))}
            {!!related.length && (
              <span className="kg-hint-relations">
                {related.slice(0, 3).map((edge, index) => {
                  const outgoing = edge.from === id
                  const target = outgoing ? edge.to : edge.from
                  return (
                    <span className="kg-hint-line" key={index}>
                      <small>
                        {edge.predicate === 'usesCloudResource' && !outgoing
                          ? 'Used by'
                          : edge.labels[outgoing ? 0 : 1]}
                      </small>
                      <span>{trace.labels.get(target)}</span>
                    </span>
                  )
                })}
                {related.length > 3 && <small>+{related.length - 3} more connections</small>}
              </span>
            )}
          </>
        ) : (
          preview(id, true)
        )}
      </>
    )
  }
  const pending = knowledge?.claims.filter((c) => !c.approved).length
  const ontology = view === 'Ontology'
  const drafts = knowledge?.ontology?.filter((d) => d.status === 'pending').length
  const quality = view === 'Quality'
  const report = useMemo(
    () => (quality ? knowledgeQuality(complete, knowledge?.claims ?? [], today) : undefined),
    [quality, complete, knowledge?.claims, today],
  )
  const review = view === 'Review' || ontology || quality
  function inspect(id: string) {
    setExplorerGroup(undefined)
    traceTo(undefined)
    if (!infra?.ids.has(id)) restrict('')
    search('')
    select(id)
    if (!embedded) show('Explorer')
  }
  function investigate(id: string) {
    location.hash = infrastructureLink(
      'Investigations',
      infra?.services.get(id) ?? scope.key,
      scope.environment,
      id,
    )
  }
  function groupActions(group: string, label?: string) {
    let askGroupAllowed = true
    if (label) {
      const members = model.all.filter(
        (e) => e.group === group && e.branch === label && (!infra || infra.ids.has(e.id)),
      )
      if (members.some((e) => e.privateKind)) askGroupAllowed = false
      if (members.length === 1) return nodeActions(members[0].id)
    }
    const actions: NodeAction[] = askGraph && askGroupAllowed ? [askGroup(askGraph, group, label)] : []
    if (embedded) return actions
    actions.push({
      label: 'Show in Explorer',
      icon: <TwoToneIcon {...viewGlyphs.Explorer} size={16} />,
      run: () => {
        traceTo(undefined)
        search('')
        select()
        setOffset(0)
        setExplorerGroup({ domain: group, branch: label })
        show('Explorer')
      },
    })
    return actions
  }
  function nodeActions(id: string) {
    const node = model.entries.get(id)!
    const { claim, row } = node
    const openNode = openAction(node)
    const actions: NodeAction[] = []
    if (!embedded)
      actions.push({
        label: 'Show in Explorer',
        icon: <TwoToneIcon {...viewGlyphs.Explorer} size={16} />,
        run: () => inspect(id),
      })
    if (askGraph && !node.privateKind) actions.unshift(askNode(askGraph, node))
    if (openNode) actions.push({ label: 'Open record', icon: <ArrowUpRight />, run: openNode })
    if (infra && row?.service)
      actions.push({ label: 'Investigate service', icon: <Activity />, run: () => investigate(id) })
    if (claim) return actions

    function start(mode: Trace['mode']) {
      setSection(undefined)
      traceTo({ mode, from: id, people: trace?.people ?? true })
    }
    actions.push({
      label: 'Trace path from here',
      icon: <Route />,
      divider: true,
      run: () => start('Path'),
    })
    if (trace?.mode === 'Path' && result?.from && result.from.id !== id)
      actions.push({ label: 'Trace path to here', icon: <Target />, run: () => pick(id) })
    actions.push({ label: 'Show impact', icon: <Network />, run: () => start('Impact') })
    return actions
  }
  const shown = emphasis
    ? [...emphasis.ids].map((id) => model.entries.get(id)!)
    : view === 'Graph'
      ? (sectionNodes ?? map.nodes)
      : exploring
        ? remotePage
          ? matches
          : matches.slice(first, last)
        : matches
  // Follow the persistent selection, not transient pointer highlights on the way to chat.
  const summary: Record<string, number | string> = {}
  if (report) {
    summary.purpose =
      'Knowledge quality checks. Counts are findings, not confirmed errors. Age means newest evidence first observed at least 90 days ago.'
    Object.assign(summary, report.counts)
    if (knowledge?.gaps) {
      summary.openGaps = knowledge.gaps.length
      for (const kind of ['dependency', 'decision', 'owner', 'corroboration', 'evidence'])
        summary[kind + 'Gaps'] = knowledge.gaps.filter((g) => g.kind === kind).length
      summary.enrichment = knowledge.automatic && knowledge.next ? 'Scheduled' : 'Off'
      summary.waitingFor = knowledge.selection?.waiting?.join(', ') || ''
    }
  } else if (review) {
    summary.purpose = ontology
      ? 'Explore entity types and certify relationship definitions'
      : 'Review proposed knowledge links and manage sources'
    if (example) summary.availability = 'Extraction is only available in a personal workspace'
    if (knowledge) {
      summary.pendingLinks = pending ?? 0
      summary.approvedLinks = knowledge.claims.length - (pending ?? 0)
    }
  } else {
    summary.purpose = 'Explore connections between workspace records and approved evidence'
    summary.searchResults = total
    if (view === 'Graph') {
      summary.displayedNodes = map.nodes.length
      summary.displayedLinks = map.links.length
      if (section) {
        summary.selectedSection = (section.group + ' / ' + section.label).slice(0, 200)
        summary.sectionNodes = shown.length
      }
    }
    if (entry && !entry.privateKind) {
      summary.selectedNode = entry.claim ? 'Approved evidence' : entry.label.slice(0, 200)
      summary.connectedLinks =
        view === 'Graph' ? (linkCounts.get(entry.id) ?? 0) : (model.neighbors.get(entry.id)?.length ?? 0)
    }
  }
  if (trace && result) {
    summary.purpose =
      trace.mode === 'Path'
        ? 'Trace the shortest connection between two nodes'
        : 'Inspect explicit downstream dependencies'
    summary.tracedLinks = result.links.size
    summary.reachable = result.reached.size
  }
  if (incident) {
    summary.purpose = 'Incident investigation and potential service impact'
    summary.incident = incident.incident.title
    summary.affectedServices = impactCount
  }
  const privateTrace = result && [...result.ids].some((id) => model.entries.get(id)?.privateKind)
  useReadingView({
    trace: privateTrace ? undefined : trace,
    page: embedded ? 'infrastructure' : 'knowledge',
    layout: trace?.mode ?? view,
    summary,
    focus: !review && entry?.row?.kind !== 'person' ? entry?.row : undefined,
    selectedConceptId:
      !review && entry && !entry.privateKind && !entry.row && !entry.claim ? entry.id : undefined,
    selectedClaimId: review ? undefined : entry?.claim?.id,
    rows: review ? [] : (entry ? [entry] : shown).flatMap((m) => (m.row ? [m.row] : [])),
    filters:
      review || trace
        ? []
        : [
            activeFilter,
            explorerGroup ? [explorerGroup.domain, explorerGroup.branch].filter(Boolean).join(' / ') : '',
            ...(infra ? [scope.environment, scope.selected ? nameOf(scope.selected) : ''] : []),
            query && 'Search: ' + query,
          ].filter(Boolean),
  })
  const scopeFilters = !!scope.all.length && (
    <InfrastructureFilters
      scope={scope}
      change={(s, env) => {
        select()
        location.hash = embedded ? infrastructureLink('Topology', s, env) : knowledgeTopologyLink(s, env)
      }}
    />
  )
  const empty =
    infra && !query
      ? 'No infrastructure in this selection. Check your filters or connections.'
      : !model.all.length
        ? 'No records to map yet. Add a project, task or document to get started.'
        : 'No matches. Try a different search or group.'
  const content = (
    <>
      <div className="kg-tools line" data-tracing={!!trace || undefined}>
        {!review && !trace && (
          <div className="kg-search">
            <SearchField
              label={embedded ? 'Search topology' : 'Search knowledge'}
              maxLength={512}
              value={query}
              onChange={(e) => {
                setOffset(0)
                search(e.target.value)
                select(undefined)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches.length) select(matches[0].id)
              }}
            />
            <Popover
              label="Search filters"
              title={filterSummary || 'Search filters'}
              valueLabel={filterSummary}
              align="end"
              className={'quiet kg-filter' + (filterSummary ? ' active' : '')}
              surface="ds-panel kg-search-filters"
              trigger={<SlidersHorizontal />}
            >
              {() => (
                <>
                  {!embedded && (
                    <div className="ds-panel-row">
                      Domain
                      <Select
                        label="Filter domain"
                        value={filterDomain || 'all'}
                        options={[
                          { value: 'all', label: 'All domains' },
                          ...groups.map((value) => ({
                            value,
                            label: value,
                            icon: (
                              <i
                                className="kg-domain-dot"
                                aria-hidden="true"
                                style={{ background: sectorColors[value] }}
                              />
                            ),
                          })),
                        ]}
                        onChange={(value) => {
                          restrict(value === 'all' ? '' : value)
                          select()
                        }}
                      />
                    </div>
                  )}
                  <Field className="ds-panel-row">
                    <span>
                      Include related results
                      <small>Also match by meaning.</small>
                    </span>
                    <Toggle
                      aria-label="Include related results"
                      checked={related}
                      onChange={(e) => {
                        setOffset(0)
                        setRelated(e.target.checked)
                        select()
                      }}
                    />
                  </Field>
                </>
              )}
            </Popover>
          </div>
        )}
        {embedded && !trace && !incident && scopeFilters && (
          <div className="line kg-legend" data-topology>
            {scopeFilters}
          </div>
        )}
        {!embedded && !example && !review && (
          <Tooltip
            className="end"
            variant="quiet"
            hint="Refresh knowledge"
            aria-label="Refresh knowledge"
            onClick={sync.refresh}
          >
            <RefreshCw />
          </Tooltip>
        )}
      </div>
      {sync.error && (
        <Notice role="alert">
          {sync.error}{' '}
          <Button variant="action" onClick={sync.refresh}>
            Retry
          </Button>
        </Notice>
      )}
      {report ? (
        <KnowledgeQuality
          report={report}
          state={knowledge}
          entries={complete.entries}
          busy={sync.pending || !!sync.data?.stage}
          change={sync.knowledge}
          hasEntities={!!complete.all.length}
          inspect={inspect}
          refresh={example ? undefined : sync.refresh}
          loading={!example && !sync.data && !sync.error}
          review={(c) => {
            reviewLink(c?.id)
            show('Review')
          }}
        />
      ) : ontology ? (
        <KnowledgeOntology
          model={personal}
          items={items}
          state={knowledge}
          example={example}
          busy={sync.pending || !!sync.data?.stage}
          change={sync.knowledge}
          review={() => show('Review')}
          inspect={inspect}
        />
      ) : review && example ? (
        <EmptyState variant="page" className="kg-review-example">
          <TwoToneIcon {...viewGlyphs.Review} size="auto" />
          <h2>No links to review</h2>
          <p>Span doesn’t suggest links for example records.</p>
          <Anchor className="pill" href={personalKnowledgeReview}>
            Open personal workspace
          </Anchor>
        </EmptyState>
      ) : review ? (
        <motion.div {...update} className="kg-review">
          {knowledge ? (
            <>
              <div className="ai-panel" aria-label="Knowledge">
                <KnowledgeReview
                  initialId={reviewId}
                  items={items}
                  state={knowledge}
                  busy={sync.pending || !!sync.data?.stage}
                  extracting={sync.data?.stage === 'Extracting knowledge'}
                  change={sync.knowledge}
                  refresh={sync.refresh}
                  footer={footer}
                />
              </div>
              <div className="knowledge-footer" ref={setFooter} />
            </>
          ) : (
            !sync.error &&
            (sync.data ? (
              <small role="status">Knowledge extraction is unavailable.</small>
            ) : (
              <LoadingIndicator block label="Loading sources" />
            ))
          )}
        </motion.div>
      ) : view === 'Graph' && loadingGraph ? (
        <SpanLoading label="Loading knowledge graph" />
      ) : (
        <>
          {incident ? (
            <div className="line kg-incident">
              <span className="line kg-severity">
                <Siren />
                {incident.severity}
              </span>
              <TooltipLink
                className="quiet kg-incident-title"
                href={'#/incidents/' + encodeURIComponent(incident.incident.id)}
                hint={incident.incident.title}
                aria-label={incident.incident.title}
              >
                <span className="clip">{incident.incident.title}</span>
                <ArrowUpRight />
              </TooltipLink>
              {example && <small>Simulated</small>}
              <small
                className="clip kg-incident-context"
                role="status"
                style={{ color: highlighted ? incident.colors.get(highlighted) : undefined }}
              >
                {highlighted && model.entries.has(highlighted) ? (
                  (incident.descriptions.get(highlighted) ?? model.entries.get(highlighted)!.label)
                ) : cause ? (
                  <>
                    {incident.descriptions.get(cause)} ·{' '}
                    <strong style={{ color: incident.colors.get(cause) }}>
                      {incident.labels.get(cause)}
                    </strong>
                  </>
                ) : (
                  'Root cause unknown'
                )}
              </small>
              <Popover
                label="Incident impact"
                valueLabel={impactLabel}
                className="quiet kg-impact-toggle end"
                surface="ds-panel kg-impact-list"
                align="end"
                trigger={
                  <>
                    Impact <span>{impactCount}</span>
                    <ChevronDown />
                  </>
                }
              >
                {(close) => (
                  <>
                    <div className="line kg-impact-heading">
                      <strong>Current impact</strong>
                      <small className="end">
                        {impactCount} {impactCount === 1 ? 'service' : 'services'}
                      </small>
                    </div>
                    {incidentKeys.map((key) => (
                      <Button
                        key={key}
                        variant="quiet"
                        className="line kg-impact-item"
                        data-current={highlighted === key || undefined}
                        data-downstream={incident.affected[0] === key || undefined}
                        onPointerEnter={() => servicePreview.set([key])}
                        onPointerLeave={() => servicePreview.set([])}
                        onFocus={(event) => {
                          if (event.currentTarget.matches(':focus-visible')) servicePreview.set([key])
                        }}
                        onBlur={() => servicePreview.set([])}
                        onClick={() => {
                          servicePreview.set([])
                          close()
                          pick(key)
                        }}
                      >
                        <i aria-hidden="true" style={{ background: incident.colors.get(key) }} />
                        <span>{incident.labels.get(key)}</span>
                        <small className="end">{incident.descriptions.get(key)}</small>
                      </Button>
                    ))}
                    {incident.recovery && <RecoveryChecks review={incident.recovery} compact />}
                  </>
                )}
              </Popover>
              <Anchor
                className="quiet kg-incident-clear"
                aria-label="Clear incident highlight"
                href={
                  topologyQuery
                    ? (embedded ? '#/infrastructure?' : '#/knowledge?') + topologyQuery
                    : '#/knowledge'
                }
              >
                <X />
              </Anchor>
            </div>
          ) : exploring || (infra && !embedded) || trace || kb.pending || kb.status === 'fallback' ? (
            <div className="line kg-legend" data-topology={!!infra || undefined}>
              {trace ? (
                <span className="kt-info">All groups</span>
              ) : exploring && explorerGroup ? (
                <Button
                  variant="quiet"
                  aria-label={
                    explorerGroup.branch
                      ? 'Clear branch filter: ' + explorerGroup.branch
                      : 'Clear domain filter: ' + explorerGroup.domain
                  }
                  onClick={() => {
                    setExplorerGroup(undefined)
                    setOffset(0)
                    select()
                  }}
                >
                  <span className="clip">{explorerGroup.branch ?? explorerGroup.domain}</span>
                  <X />
                </Button>
              ) : null}
              {infra && !embedded && !trace && (
                <>
                  {scopeFilters}
                  <TooltipLink
                    className="quiet"
                    aria-label="Open Infrastructure"
                    hint="Open Infrastructure"
                    href={infrastructureLink('Overview', scope.key, scope.environment)}
                  >
                    <ArrowUpRight />
                  </TooltipLink>
                </>
              )}
              {exploring && (
                <small className="end" role="status">
                  {total > pageSize ? `${first + 1}–${last} of ${total}` : `${total} results`}
                </small>
              )}
              {kb.pending && <small role="status">Searching…</small>}
              {kb.status === 'fallback' && <small role="status">Showing local keyword matches</small>}
              {exploring && total > pageSize && (
                <>
                  <Button
                    variant="quiet"
                    aria-label="Previous results"
                    disabled={!first}
                    onClick={() => turnPage(first - pageSize)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    variant="quiet"
                    aria-label="Next results"
                    disabled={last === total}
                    onClick={() => turnPage(last)}
                  >
                    <ChevronRight />
                  </Button>
                </>
              )}
            </div>
          ) : null}
          <div className="kg-content">
            <motion.div
              className="kg-main"
              layout={reduced ? false : 'position'}
              transition={{ duration: 0.32, ease: 'easeOut' }}
            >
              {!matches.length ? (
                <EmptyState variant="page">{kb.pending ? 'Searching…' : empty}</EmptyState>
              ) : view === 'Graph' ? (
                <RadialMap
                  {...map}
                  flow={flow}
                  preview={incident ? servicePreview : undefined}
                  emphasis={emphasis?.ids.size ? emphasis : undefined}
                  ambient={!trace}
                  attention={trace || incident ? undefined : infra?.alerts}
                  cornerPreview={dialog}
                  linkAccent={investigation?.linkAccent}
                  label={embedded ? 'Infrastructure topology' : 'Workspace knowledge'}
                  selected={entry?.id}
                  onSelect={pick}
                  onPreviousNode={
                    entry && selection.history.length ? () => commit(previousNode(selection)) : undefined
                  }
                  nodeActions={nodeActions}
                  groupActions={groupActions}
                  canvasActions={[
                    { label: trace ? 'Close trace' : 'Trace connections', icon: <Route />, run: toggleTrace },
                  ]}
                  onFocusNode={(id) => {
                    if (trace) {
                      traceTo(undefined)
                      search('')
                      if (!id || !infra?.ids.has(id)) restrict('')
                    }
                    select(id)
                  }}
                  onHighlight={highlight}
                  renderHint={nodeHint}
                  onBranchSelect={
                    trace
                      ? undefined
                      : (group, label) => {
                          select()
                          setSection({ group, label })
                        }
                  }
                />
              ) : (
                <motion.div className="kg-explorer" key={first} {...update}>
                  {shown.map((n) => {
                    return (
                      <Button
                        className="kg-row line"
                        data-record-row={n.row?.id}
                        key={n.id}
                        onClick={() => (n.row?.incident ? pick(n.id) : select(n.id))}
                        aria-pressed={entry?.id === n.id}
                      >
                        {glyph(n)}
                        <span className="clip">{n.label}</span>
                        <small className="end">{n.type}</small>
                        <small>
                          {model.neighbors.get(n.id)!.length === 1
                            ? '1 link'
                            : model.neighbors.get(n.id)!.length + ' links'}
                        </small>
                        <ChevronRight />
                      </Button>
                    )
                  })}
                </motion.div>
              )}
              {view === 'Graph' && matches.length > 0 && (
                <GraphStatus
                  ref={status}
                  entries={model.entries}
                  entry={entry}
                  section={section}
                  sectionCount={sectionNodes?.length}
                  nodeCount={map.nodes.length}
                  linkCount={map.links.length}
                  counts={linkCounts}
                  total={total}
                />
              )}
            </motion.div>
            {(infra || incidentId) && view === 'Graph' && (
              <InfrastructurePreview
                host={host.current}
                onDialog={setDialog}
                model={model}
                entries={model.all}
                entry={infra || rootCause || impact ? entry : undefined}
                cause={rootCause}
                impact={impact}
                scope={entry && infra?.services.get(entry.id)}
                pick={pick}
                investigate={investigate}
              />
            )}
            {trace && result && (
              <KnowledgeTrace
                askGraph={privateTrace ? undefined : askGraph}
                trace={trace}
                result={result}
                model={model}
                change={traceTo}
                close={toggleTrace}
                inspect={inspect}
              />
            )}
            {(view === 'Explorer' || (view === 'Graph' && entry?.lesson)) && (
              <AnimatePresence>
                {entry && (
                  <motion.aside
                    aria-label="Knowledge details"
                    className="kg-details"
                    initial={reduced ? false : { opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: reduced ? 0 : 20 }}
                    transition={{ duration: reduced ? 0 : 0.24, ease: 'easeOut' }}
                  >
                    <div className="line">
                      <span>{entry.claim ? 'Evidence' : entry.group}</span>
                      <small> / {entry.type}</small>
                      <Tooltip
                        className="end"
                        variant="quiet"
                        hint="Close details"
                        aria-label="Close details"
                        onClick={() => select(undefined)}
                      >
                        <X />
                      </Tooltip>
                    </div>
                    <motion.div key={entry.id} {...update} className="kg-detail-body">
                      <h2>{entry.label}</h2>
                      {entry.aliases?.length && <small>Also known as {entry.aliases.join(', ')}</small>}
                      {entry.row && preview(entry.id)}
                      {entry.factorySummary && (
                        <div
                          className="kg-facts"
                          data-decision={
                            entry.lesson?.decision || entry.lesson?.rollbackEvidence ? true : undefined
                          }
                        >
                          {entry.factorySummary.split('\n').map((fact) => (
                            <p key={fact}>{fact}</p>
                          ))}
                        </div>
                      )}
                      {entry.claim && <Evidence claim={entry.claim} />}
                      <div className="line kg-record-actions">
                        {askGraph && !entry.privateKind && (
                          <Button
                            variant="quiet"
                            onClick={() =>
                              askGraph(
                                entry.type === 'factory lesson'
                                  ? 'Explain this Factory lesson and its limits. Separate the agent observation from recorded checks and suggest what to verify for the next task.'
                                  : entry.factoryHref
                                    ? 'Trace this Factory run. What changed, which requirements lack linked passing tests, and what production deployments or incidents are recorded? Cite evidence and distinguish mentions from test results.'
                                    : entry.factorySummary
                                      ? 'Which repair findings recur in this repository? Use the visible Factory sessions and suggest checks for the next change. Cite evidence and label uncertainty.'
                                      : 'Explain this selection and cite its direct relationships and source evidence.',
                                entry.factoryHref || entry.factorySummary
                                  ? { id: entry.id, label: entry.label }
                                  : undefined,
                              )
                            }
                          >
                            <MessageSquare /> Ask agent
                          </Button>
                        )}
                        {openSelected && (
                          <Button variant="action" onClick={openSelected}>
                            Open record <ArrowUpRight />
                          </Button>
                        )}
                        {view === 'Explorer' && model.entries.has(entry.id) && (
                          <Button variant="quiet" onClick={() => show('Graph')}>
                            <TwoToneIcon {...viewGlyphs.Graph} size={16} />
                            Show on graph
                          </Button>
                        )}
                      </div>
                      {entry.checkout && repositories?.filter((repo) => checkoutNodeId(repo) === entry.id).map((repo) => (
                        <Anchor key={repo.id} className="quiet" href={'#/code-intelligence?repo=' + encodeURIComponent(repo.id)}>
                          Code intelligence · {repo.name} <ArrowUpRight />
                        </Anchor>
                      ))}
                      {entry.checkout && (
                        <Anchor className="quiet" href="#/integrations?view=repositories">
                          Manage repositories <ArrowUpRight />
                        </Anchor>
                      )}
                      {entry.factoryHref && (
                        <Anchor className="quiet" href={entry.factoryHref}>
                          Open in Factory <ArrowUpRight />
                        </Anchor>
                      )}
                      <Connections model={personal} entry={entry} select={select} />
                    </motion.div>
                  </motion.aside>
                )}
              </AnimatePresence>
            )}
          </div>
        </>
      )}
    </>
  )
  return (
    <div
      ref={host}
      className="kg-page"
      data-engine={kb.status === 'ready' ? 'meilisearch' : kb.status}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) {
          if (trace) toggleTrace()
          else select(undefined)
        }
      }}
    >
      {!embedded && (
        <ViewTabs
          label="Knowledge view"
          panelId="knowledge-view"
          tabs={views.map((key) => ({
            key,
            label: key,
            count:
              key === 'Review' ? pending || undefined : key === 'Ontology' ? drafts || undefined : undefined,
          }))}
          value={view}
          icon={(v) => <TwoToneIcon {...viewGlyphs[v]} size={16} />}
          onChange={(v) => {
            if (v === view) return
            traceTo(undefined)
            reviewLink(undefined)
            setOffset(0)
            setExplorerGroup(undefined)
            show(v)
            setSection(undefined)
            if (selection.pending || v === 'Review' || v === 'Ontology' || v === 'Quality') select()
          }}
        />
      )}
      {embedded ? (
        content
      ) : (
        <div className="kg-panel" id="knowledge-view" role="tabpanel" aria-label={view}>
          {content}
        </div>
      )}
    </div>
  )
}

function GraphStatus({
  ref,
  entries,
  entry,
  section,
  sectionCount,
  nodeCount,
  linkCount,
  counts,
  total,
}: {
  ref: Ref<(id?: string) => void>
  entries: Map<string, Entry>
  entry?: Entry
  section?: { label: string }
  sectionCount?: number
  nodeCount: number
  linkCount: number
  counts: Map<string, number>
  total: number
}) {
  const [highlighted, highlight] = useState<string>()
  useImperativeHandle(ref, () => highlight, [])
  const inspected = (highlighted && entries.get(highlighted)) || entry
  const visibleLinks = inspected ? (counts.get(inspected.id) ?? 0) : 0
  return (
    <small className="kg-map-status" role="status">
      {!highlighted && section && sectionCount ? (
        <>
          <strong className="clip">{section.label}</strong>
          <span>
            {' '}
            · {sectionCount} {sectionCount === 1 ? 'record' : 'records'}
          </span>
        </>
      ) : inspected ? (
        <>
          <strong className="clip">{inspected.label}</strong>
          <span> · {visibleLinks === 1 ? '1 link' : visibleLinks + ' links'}</span>
        </>
      ) : (
        <span className="clip">
          {nodeCount < total ? `${nodeCount} of ${total}` : nodeCount} nodes · {linkCount} links
        </span>
      )}
    </small>
  )
}

function Evidence({ claim }: { claim: NonNullable<Entry['claim']> }) {
  return (
    <div className="kg-evidence">
      <p>“{claim.quote}”</p>
      <ConfidenceDetail claim={claim} />
      {claim.temporalStatus && <small>{validity(claim)}</small>}
      <div className="line">
        {claim.app === 'documents' ? (
          <TwoToneIcon {...workspaceGlyphs.documents} size={16} />
        ) : (
          <IntegrationLogo id={claim.app} />
        )}
        {claim.url && /^(https:\/\/|#\/documents\/)/.test(claim.url) ? (
          <Anchor className="clip" href={claim.url} target="_blank" rel="noreferrer">
            {claim.title}
            <ArrowUpRight />
          </Anchor>
        ) : (
          <small>{claim.title}</small>
        )}
      </div>
    </div>
  )
}

function Connections({
  model,
  entry,
  select,
}: {
  model: ReturnType<typeof knowledgeMap>
  entry: Entry
  select: (id: string) => void
}) {
  const rows = model.neighbors.get(entry.id)!
  const facts = rows.flatMap((n) => model.entries.get(n.id)?.claim ?? [])
  const records = rows.filter(({ id }) => {
    const neighbor = model.entries.get(id)!
    return !neighbor.claim
  })
  const lineage = entry.lesson
  const tasks = records.filter(({ id }) => id === lineage?.creator || lineage?.consumers.has(id))
  const revisions = records.filter(({ id }) => lineage && model.entries.get(id)?.lesson)
  const other = records.filter((row) => !tasks.includes(row) && !revisions.includes(row))
  function connection({ id, label }: (typeof rows)[number], index: number) {
    const n = model.entries.get(id)!
    const uses = lineage?.consumers.get(id) ?? n.lesson?.consumers.get(entry.id)
    const comparison = lineage?.comparisons.get(id)
    return (
      <div key={index}>
        <Button className="kg-neighbor line" onClick={() => select(id)}>
          {glyph(n)}
          <span>
            <small>{label}</small>
            {n.label}
          </span>
          <ChevronRight className="end" />
        </Button>
        {comparison && (
          <Panel className="kg-lesson-comparison" aria-label="Lesson comparison">
            {comparison.rollback && <small>Automatic rollback · Results at the time</small>}
            <strong>{comparison.summary}</strong>
            <div className="kg-lesson-rates">
              {(['original', 'replacement'] as const).map((version) => {
                const result = comparison[version]
                const title = version === 'original' ? 'Original' : 'Replacement'
                const fraction = result.helped + ' of ' + result.assessed + ' helped'
                return (
                  <div key={version}>
                    <small>{title}</small>
                    <strong>{result.percent === null ? '—' : Number(result.percent.toFixed(1)) + '%'}</strong>
                    {result.percent !== null && (
                      <ProgressBar
                        role="meter"
                        label={title + ' share of tasks helped'}
                        value={result.percent}
                        valueText={fraction}
                        color={version === 'original' ? 'var(--muted)' : 'var(--link)'}
                      />
                    )}
                    <span>{result.assessed ? fraction : 'No clear results'}</span>
                    {!!(result.unclear || result.pending) && (
                      <small>
                        {result.unclear} unclear · {result.pending} pending
                      </small>
                    )}
                  </div>
                )
              })}
            </div>
            <small>
              {comparison.rollback
                ? 'Factory restored the original because the replacement helped a smaller share of tasks. Each version had at least two clear results.'
                : comparison.trend === 'waiting'
                  ? 'Each version needs two tasks with clear results.'
                  : 'Based on test-backed assessments. The tasks may differ.'}
            </small>
          </Panel>
        )}
        {uses?.map(({ session, reports, href, outcome }) => {
          const result = useEvidence(outcome)
          return (
            <div className="kg-lesson-reports" key={session}>
              {reports.map((report, i) => (
                <p key={i}>
                  <small>Reported by {reportLabel(report)}</small>
                  {report.action ?? 'Action details withheld.'}
                </p>
              ))}
              <p>
                {lineage?.rollbackEvidence?.has(session) && (
                  <small className="kg-decision-evidence">Counted toward rollback</small>
                )}
                {lineage?.decision?.sessions.includes(session) && (
                  <small className="kg-decision-evidence">
                    Counted toward {lineage.decision.replacement ? 'replacement' : 'retirement'}
                  </small>
                )}
                <small>{result.reason ? 'Delivery assessment' : 'Outcome'}</small>
                <strong>{result.label}</strong>
                {result.reason && ' · ' + result.reason}
                <small>{result.detail}</small>
              </p>
              {href && (
                <div className="line">
                  <Anchor className="quiet" href={href}>
                    View briefing <ArrowUpRight />
                  </Anchor>
                  {result.reason && (
                    <Anchor
                      className="quiet"
                      href={'#/factory?run=' + encodeURIComponent(session) + '&view=checks'}
                    >
                      View checks <ArrowUpRight />
                    </Anchor>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    )
  }
  return (
    <>
      {!!facts.length && (
        <>
          <h3>Evidence · {facts.length}</h3>
          {facts.map((claim) => (
            <Evidence key={claim.id} claim={claim} />
          ))}
        </>
      )}
      {lineage && (
        <>
          {revisions.map(connection)}
          <h3>Lesson history</h3>
          {!!lineage.consumers.size && (
            <p className="kg-lesson-results">
              {lessonResults(lineage.consumers)}
              <small>One result per task, based on the latest approved run.</small>
            </p>
          )}
          {tasks.map(connection)}
          {!lineage.consumers.size && <small>No other tasks have reported using this lesson.</small>}
        </>
      )}
      <h3>Connections · {other.length}</h3>
      {!other.length && <small>No linked records yet.</small>}
      {other.map(connection)}
    </>
  )
}
