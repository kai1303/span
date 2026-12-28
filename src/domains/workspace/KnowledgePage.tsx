import { useReadingView } from '../../readingView'
import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Activity,
  ArrowUpRight,
  Box,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  FileText,
  GitPullRequest,
  Goal,
  Handshake,
  Link2,
  List,
  MessageSquare,
  Network,
  RefreshCw,
  Rocket,
  Route,
  Server,
  Siren,
  Shapes,
  Target,
  TriangleAlert,
  UserRound,
  Video,
  Waypoints,
  X,
} from 'lucide-react'
import {
  Anchor,
  Button,
  EmptyState,
  Notice,
  SearchField,
  Select,
  Switcher,
  Tooltip,
} from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import { RadialMap } from '../../design-system/RadialMap'
import { parseDay } from '../../design-system/dates'
import { hasWorkflow } from '../../collections/filters'
import type { SummaryProps } from '../contracts'
import { validity } from './knowledge'
import { branches, domains, knowledgeMap, mapWindow, type Entry } from './knowledgeMap'
import { example } from './repository'
import { useAiSync } from './useAiSync'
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

const views = ['Graph', 'Explorer', 'Review', 'Ontology', 'Quality'] as const
const sectorColors = {
  Delivery: 'var(--negative)',
  Operations: 'var(--positive)',
  Strategy: 'var(--warning)',
  People: 'var(--link)',
  Organization: '#bc9cf5',
  Engineering: '#66b8ef',
  Knowledge: '#d3cc79',
  Communication: '#e79aba',
}
const icons = { Graph: Network, Explorer: List, Review: CheckCircle2, Ontology: Shapes, Quality: Activity }
function glyph(entry: Entry) {
  if (entry.claim) return { slack: MessageSquare, googlemeet: Video, documents: FileText }[entry.claim.app]
  if (!entry.row) return Shapes
  const kind = entry.row?.kind
  const recordIcons = {
    project: Box,
    person: UserRound,
    stakeholder: UserRound,
    meeting: CalendarDays,
    service: Server,
    deployment: Rocket,
    incident: Siren,
    risk: TriangleAlert,
    issue: CheckCircle2,
    link: Link2,
    decision: GitPullRequest,
    commitment: Handshake,
    objective: Target,
    strategy: Goal,
  }
  return kind && kind in recordIcons ? recordIcons[kind as keyof typeof recordIcons] : FileText
}

type Props = Pick<SummaryProps, 'items' | 'open' | 'today'> & { askGraph?: (prompt: string) => void }
export function KnowledgePage({ items, open, askGraph, today }: Props) {
  const sync = useAiSync(!example)
  const knowledge = sync.data?.knowledge
  const [reviewId, reviewLink] = useState<string>()
  const [footer, setFooter] = useState<HTMLDivElement | null>(null)
  const [trace, traceTo] = useState<Trace>()
  const [view, show] = useState<(typeof views)[number]>('Graph')
  const [query, search] = useState('')
  const [filter, restrict] = useState('')
  const [highlighted, highlight] = useState<string>()
  const [selected, setSelected] = useState<string>()
  const [section, setSection] = useState<{ group: string; label: string }>()
  function select(id?: string) {
    setSection(undefined)
    setSelected(id)
    highlight(undefined)
  }
  const { reduced, update } = useControlMotion()
  const model = useMemo(() => knowledgeMap(items, knowledge?.claims ?? []), [items, knowledge?.claims])
  const groups = useMemo(() => domains.filter((d) => model.all.some((n) => n.group === d)), [model])
  const activeFilter = groups.some((d) => d === filter) ? filter : ''
  const result = useMemo(() => trace && traceGraph(model, trace), [model, trace])
  const selectedEntry = selected ? model.entries.get(selected) : undefined
  const entry = trace ? undefined : selectedEntry
  function pick(id?: string) {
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
  const inspected = view === 'Graph' && ((highlighted && model.entries.get(highlighted)) || entry)
  const matches = useMemo(() => {
    if (trace) return model.all
    const q = query.trim().toLowerCase()
    return model.all.filter(
      (e) => (!activeFilter || activeFilter === e.group) && (!q || model.searchIndex.get(e.id)!.includes(q)),
    )
  }, [model, query, activeFilter, trace])
  // Keep the same overview while following links. Expand filtered results on demand.
  const overview = useMemo(() => mapWindow(model, matches), [model, matches])
  const expand =
    entry && (matches.length !== model.all.length || overview.nodes.length < model.all.length)
      ? entry.id
      : undefined
  const map = useMemo(() => {
    const { nodes, links } =
      result && overview.nodes.length < matches.length
        ? mapWindow(model, matches, undefined, [...result.ids])
        : expand
          ? mapWindow(model, matches, expand)
          : overview
    return {
      nodes: nodes.map((n) => ({
        ...n,
        color: 'var(--secondary)',
        sectorColor: sectorColors[n.group],
      })),
      links,
    }
  }, [matches, model, overview, expand, result])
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
    if (!entry) return
    const relations = new Map<string, string>()
    for (const { id, label } of model.neighbors.get(entry.id) ?? []) {
      const row = model.entries.get(id)?.row
      relations.set(id, label === 'Includes' && row ? (branches[row.kind] ?? label) : label)
    }
    return { title: 'Focus', ids: [entry.id], relations }
  }, [entry, section, sectionNodes, model])
  const visibleLinks = inspected
    ? map.links.filter(({ from, to }) => from === inspected.id || to === inspected.id).length
    : 0
  function preview(id: string) {
    const { row, claim, type } = model.entries.get(id)!
    const count = model.neighbors.get(id)!.length
    const owner = row?.owner && model.entries.get(row.owner)?.label
    const summary = claim
      ? '“' + claim.quote + '”'
      : row?.kind === 'person' || row?.kind === 'stakeholder'
        ? row.role
        : row?.summary || row?.body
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
        <div className="kg-attribution">
          {owner && (
            <span className="clip" aria-label={'Owner ' + owner}>
              <UserRound />
              {owner}
            </span>
          )}
          {when && (
            <span>
              <CalendarDays />
              Due {when}
            </span>
          )}
          {(!owner || !when) && (
            <span>
              <Waypoints />
              {count === 1 ? '1 link' : count + ' links'}
            </span>
          )}
        </div>
      </div>
    )
  }
  const pending = knowledge?.claims.filter((c) => !c.approved).length
  const ontology = view === 'Ontology'
  const drafts = knowledge?.ontology?.filter((d) => d.status === 'pending').length
  const quality = view === 'Quality'
  const report = useMemo(
    () => (quality ? knowledgeQuality(model, knowledge?.claims ?? [], today) : undefined),
    [quality, model, knowledge?.claims, today],
  )
  const review = view === 'Review' || ontology || quality
  function inspect(id: string) {
    restrict('')
    search('')
    select(id)
    show('Explorer')
  }
  const shown = result
    ? [...result.ids].map((id) => model.entries.get(id)!)
    : view === 'Graph'
      ? (sectionNodes ?? map.nodes)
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
    summary.searchResults = matches.length
    if (view === 'Graph') {
      summary.displayedNodes = map.nodes.length
      summary.displayedLinks = map.links.length
      if (section) {
        summary.selectedSection = (section.group + ' / ' + section.label).slice(0, 200)
        summary.sectionNodes = shown.length
      }
    }
    if (entry) {
      summary.selectedNode = entry.claim ? 'Approved evidence' : entry.label.slice(0, 200)
      summary.connectedLinks =
        view === 'Graph'
          ? map.links.filter((link) => link.from === entry.id || link.to === entry.id).length
          : model.neighbors.get(entry.id)!.length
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
  useReadingView({
    trace,
    page: 'knowledge',
    layout: trace?.mode ?? view,
    summary,
    focus: !review && entry?.row?.kind !== 'person' ? entry?.row : undefined,
    selectedConceptId: !review && entry && !entry.row && !entry.claim ? entry.id : undefined,
    selectedClaimId: review ? undefined : entry?.claim?.id,
    rows: review ? [] : (entry ? [entry] : shown).flatMap((m) => (m.row ? [m.row] : [])),
    filters: review || trace ? [] : [activeFilter, query && 'Search: ' + query].filter(Boolean),
  })
  const empty = !model.all.length
    ? 'No records to map yet. Add a project, task or document to get started.'
    : 'No matches. Try a different search or group.'
  return (
    <div
      className="kg-page"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) {
          if (trace) toggleTrace()
          else select(undefined)
        }
      }}
    >
      <div className="kg-tools line" data-tracing={!!trace || undefined}>
        <Switcher
          label="Knowledge view"
          options={views}
          value={view}
          fit
          icon={(v) => {
            const Icon = icons[v]
            return <Icon />
          }}
          count={(v) =>
            v === 'Review' ? pending || undefined : v === 'Ontology' ? drafts || undefined : undefined
          }
          onChange={(v) => {
            traceTo(undefined)
            reviewLink(undefined)
            show(v)
            setSection(undefined)
            if (v === 'Review' || v === 'Ontology' || v === 'Quality') select(undefined)
          }}
        />
        {!review && !trace && (
          <SearchField
            label="Search knowledge"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              select(undefined)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) select(matches[0].id)
            }}
          />
        )}
        {view === 'Graph' && (
          <Tooltip
            className="kt-trigger"
            variant="quiet"
            aria-pressed={!!trace}
            aria-label="Trace connections"
            hint="Trace paths and dependencies"
            onClick={toggleTrace}
          >
            <Route />
            <span>Trace</span>
          </Tooltip>
        )}
        {!example && !review && (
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
          entries={model.entries}
          busy={sync.pending || !!sync.data?.stage}
          change={sync.knowledge}
          hasEntities={!!model.all.length}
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
          items={items}
          state={knowledge}
          example={example}
          busy={sync.pending || !!sync.data?.stage}
          change={sync.knowledge}
          review={() => show('Review')}
          inspect={inspect}
        />
      ) : review ? (
        <motion.div {...update} className="kg-review">
          {example ? (
            <EmptyState>
              Knowledge extraction is available in your personal workspace. Example records stay separate.
            </EmptyState>
          ) : knowledge ? (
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
            !sync.error && (
              <small role="status">
                {sync.data ? 'Knowledge extraction is unavailable.' : 'Loading sources…'}
              </small>
            )
          )}
        </motion.div>
      ) : (
        <>
          <div className="line kg-legend">
            {trace ? (
              <span className="kt-info">All groups</span>
            ) : groups.length > 4 ? (
              <Select
                label="Filter domain"
                value={activeFilter || 'all'}
                options={['all', ...groups].map((value) => ({
                  value,
                  label: value === 'all' ? 'All domains' : value,
                }))}
                onChange={(value) => {
                  restrict(value === 'all' ? '' : value)
                  select(undefined)
                }}
              />
            ) : (
              groups.map((d) => (
                <Button
                  key={d}
                  variant="quiet"
                  aria-pressed={filter === d}
                  onClick={() => {
                    restrict(d === filter ? '' : d)
                    select(undefined)
                  }}
                >
                  {view === 'Graph' && <i aria-hidden="true" style={{ background: sectorColors[d] }} />}
                  {d}
                </Button>
              ))
            )}
            <small className="end" role="status">
              {!highlighted && section && sectionNodes?.length ? (
                <>
                  <strong className="clip">{section.label}</strong>
                  <span>
                    {' '}
                    · {sectionNodes.length} {sectionNodes.length === 1 ? 'record' : 'records'}
                  </span>
                </>
              ) : inspected ? (
                <>
                  <strong className="clip">{inspected.label}</strong>
                  <span> · {visibleLinks === 1 ? '1 link' : visibleLinks + ' links'}</span>
                </>
              ) : view === 'Graph' && map.nodes.length < matches.length ? (
                <span className="clip">
                  Showing {map.nodes.length} of {matches.length} · Search or use Explorer for all
                </span>
              ) : view === 'Graph' ? (
                <span className="clip">
                  {map.nodes.length} nodes · {map.links.length} links
                </span>
              ) : (
                `${matches.length} results`
              )}
            </small>
          </div>
          <div className="kg-content">
            <motion.div
              className="kg-main"
              layout={reduced ? false : 'position'}
              transition={{ duration: 0.32, ease: 'easeOut' }}
            >
              {!matches.length ? (
                <EmptyState variant="page">{empty}</EmptyState>
              ) : view === 'Graph' ? (
                <RadialMap
                  {...map}
                  flow={flow}
                  emphasis={result?.ids.size ? result : undefined}
                  ambient={!trace}
                  label="Workspace knowledge"
                  selected={entry?.id}
                  onSelect={pick}
                  onHighlight={highlight}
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
                <motion.div className="kg-explorer" {...update}>
                  {matches.map((n) => {
                    const Icon = glyph(n)
                    return (
                      <Button
                        className="kg-row line"
                        data-record-row={n.row?.id}
                        key={n.id}
                        onClick={() => select(n.id)}
                        aria-pressed={entry?.id === n.id}
                      >
                        <Icon />
                        <span className="clip">{n.label}</span>
                        <small className="end">{n.type}</small>
                        <small>{model.neighbors.get(n.id)!.length} links</small>
                        <ChevronRight />
                      </Button>
                    )
                  })}
                </motion.div>
              )}
            </motion.div>
            {trace && result && (
              <KnowledgeTrace
                askGraph={askGraph}
                trace={trace}
                result={result}
                model={model}
                change={traceTo}
                close={toggleTrace}
                inspect={(id) => {
                  traceTo(undefined)
                  search('')
                  restrict('')
                  select(id)
                  show('Explorer')
                }}
              />
            )}
            {view === 'Explorer' && (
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
                      <span>{entry.group}</span>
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
                      {entry.claim && <Evidence claim={entry.claim} />}
                      <div className="line">
                        {askGraph && (
                          <Button
                            variant="quiet"
                            onClick={() =>
                              askGraph(
                                'Explain this selection and cite its direct relationships and source evidence.',
                              )
                            }
                          >
                            <MessageSquare /> Ask agent
                          </Button>
                        )}
                        {entry.row && (
                          <Button variant="action" onClick={() => open(entry.row!)}>
                            Open record <ArrowUpRight />
                          </Button>
                        )}
                        <Button variant="quiet" onClick={() => show('Graph')}>
                          <Waypoints />
                          Show on graph
                        </Button>
                      </div>
                      <Connections model={model} entry={entry} select={select} />
                    </motion.div>
                  </motion.aside>
                )}
              </AnimatePresence>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function Evidence({ claim }: { claim: NonNullable<Entry['claim']> }) {
  return (
    <div className="kg-evidence">
      <p>“{claim.quote}”</p>
      <ConfidenceDetail claim={claim} />
      {claim.temporalStatus && <small>{validity(claim)}</small>}
      <div className="line">
        {claim.app === 'documents' ? <FileText /> : <IntegrationLogo id={claim.app} />}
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
  const records = rows.filter((n) => !model.entries.get(n.id)?.claim)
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
      <h3>Connections · {records.length}</h3>
      {!records.length && <small>No linked records yet.</small>}
      {records.map(({ id, label }, index) => {
        const n = model.entries.get(id)!
        const Icon = glyph(n)
        return (
          <Button key={index} className="kg-neighbor line" onClick={() => select(id)}>
            <Icon />
            <span>
              <small>{label}</small>
              {n.label}
            </span>
            <ChevronRight className="end" />
          </Button>
        )
      })}
    </>
  )
}
