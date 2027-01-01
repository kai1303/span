import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { ArrowDownUp, Menu } from 'lucide-react'
import { useRecordRows } from '../../../collections/useRecordRows'
import { Glyph } from '../../../Controls'
import {
  LoadingIndicator,
  Button,
  EmptyState,
  Field,
  Toggle,
  KeyboardShortcut,
  Panel,
  Select,
  Switcher,
} from '../../../design-system/primitives'
import { dateKey } from '../../../design-system/dates'
import { useReadingView } from '../../../readingView'
import { names, type RecordItem } from '../../../workspace'
import type { useSearchHistory } from './history'
import { defaults, excerpt, results, scopes, searchIndex, type Scope } from './query'
import { SearchFilters } from './SearchFilters'
import { isContributor } from '../identity'
import { useWorkspaceKnowledge } from './useKnowledgeSearch'
import { useMeili } from './useMeili'
import { SearchInput } from './SearchInput'
import { parseSearch } from './operators'
import { OperatorHelp } from './OperatorHelp'
import { SavedList, SavedSearches, useSavedSearches, type Saved } from './SavedSearches'
import './search.css'

const tabs = isContributor ? scopes : ([...scopes, 'Knowledge'] as const)
type Tab = Scope | 'Knowledge'

type Props = {
  revision: number
  items: RecordItem[]
  input: RefObject<HTMLInputElement | null>
  history: ReturnType<typeof useSearchHistory>
  opened?: string
  show: () => void
  bell: ReactNode
  open: (item: RecordItem) => void
  preview: (item: RecordItem) => void
}

function highlight(text: string, terms: string[]) {
  if (!terms.length) return text
  const parts: ReactNode[] = []
  const lower = text.toLowerCase()
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const term = terms.find((word) => lower.startsWith(word, i))
    if (!term) continue
    parts.push(text.slice(start, i), <mark key={i}>{text.slice(i, i + term.length)}</mark>)
    start = i + term.length
    i = start - 1
  }
  return [...parts, text.slice(start)]
}

// Search uses the browser's calendar even when the sample schedule is frozen.
function useSearchDay() {
  const [today, setToday] = useState(() => dateKey(new Date()))
  useEffect(() => {
    let timer: number
    function refresh() {
      const now = new Date()
      setToday(dateKey(now))
      const tomorrow = new Date(now)
      tomorrow.setHours(24, 0, 0, 0)
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, tomorrow.getTime() - now.getTime())
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return today
}

export function SearchPage({ revision, items, input, history, opened, show, bell, open, preview }: Props) {
  const today = useSearchDay()
  const panel = useId()
  const list = useRef<HTMLDivElement>(null)
  const rowProps = useRecordRows()
  const [query, setQuery] = useState('')
  const [related, setRelated] = useState(false)
  const queued = useRef<{ query: string; direction: number } | null>(null)
  const [tab, select] = useState<Tab>('All')
  const [filters, filter] = useState(defaults)
  const onlyGraph = tab === 'Knowledge'
  const library = useSavedSearches()
  const [current, setCurrent] = useState('')
  const index = useMemo(() => searchIndex(items), [items])
  const {
    text,
    filters: criteria,
    error,
    hasOperators,
  } = useMemo(
    () => parseSearch(query, index.choices, filters, library.me, onlyGraph, today),
    [query, index, filters, library.me, onlyGraph, today],
  )
  const includeGraph =
    !error &&
    !isContributor &&
    (onlyGraph || (tab === 'All' && !hasOperators && !Object.values(filters).some(Boolean)))
  const [order, sort] = useState('Relevance')
  const browsing = !query.trim() && !Object.values(filters).some(Boolean) && tab === 'All'
  const settings = browsing || error ? undefined : { query, tab, filters, order, related }
  const savedProps = {
    library,
    restore(entry: Saved) {
      setQuery(entry.query)
      select(entry.tab)
      filter(entry.filters)
      sort(entry.order)
      setRelated(entry.related)
      setCurrent(entry.name)
      input.current?.focus()
    },
  }
  const kb = useWorkspaceKnowledge(
    items,
    includeGraph,
    text,
    revision,
    related,
    onlyGraph,
    onlyGraph ? criteria : undefined,
  )
  // Freeze history for this query so previewing a result never reorders it.
  const [ranking, setRanking] = useState({ query, ids: history.ids })
  if (ranking.query !== query) setRanking({ query, ids: history.ids })
  const recentIds = useMemo(
    () => ranking.ids.filter((id) => index.byId.has(id) && id.length <= 64),
    [ranking, index],
  )
  const recordSearch = useMeili(text, revision, related, {
    enabled: !error && !onlyGraph && !browsing,
    warm: !error && related && !onlyGraph,
    filters: criteria,
    scope: onlyGraph ? 'All' : tab,
    newest: order === 'Last updated',
    recent: text && order === 'Relevance' && recentIds.length ? recentIds : undefined,
  })
  const { matches } = recordSearch
  const search = onlyGraph ? kb : recordSearch
  const { pending, status } = search
  const [limit, expand] = useState(50)
  // Opening a preview should not move the row out from under the pointer.
  const [recent, setRecent] = useState(history.ids)
  const { counts, hits } = useMemo(() => {
    if (onlyGraph || error) return { counts: { All: 0, Tasks: 0, Projects: 0, Documents: 0 }, hits: [] }
    if (recordSearch.counts && matches)
      return { counts: recordSearch.counts, hits: index.search(text, matches) }
    return results(
      index,
      text,
      criteria,
      tab,
      browsing || order === 'Last updated',
      matches,
      related,
      recentIds,
    )
  }, [
    index,
    text,
    criteria,
    error,
    tab,
    browsing,
    order,
    matches,
    related,
    onlyGraph,
    recordSearch.counts,
    recentIds,
  ])
  const previous = browsing ? recent.flatMap((id) => hits.find((h) => h.entry.row.id === id) ?? []) : []
  const visible = onlyGraph
    ? []
    : previous.length
      ? previous.slice(0, 10)
      : browsing
        ? hits.slice(0, 10)
        : status === 'ready'
          ? hits
          : hits.slice(0, limit)
  const snippets = useMemo(
    () =>
      browsing
        ? []
        : hits.slice(0, visible.length).map(({ entry, terms, passage }) => excerpt(entry, terms, passage)),
    [browsing, hits, visible.length],
  )
  const graph = useMemo(() => {
    if (onlyGraph || !kb.hits.length) return kb.hits
    const records = new Set(hits.map((h) => h.entry.row.id))
    return kb.hits.filter((h) => !records.has(h.node.id))
  }, [onlyGraph, kb.hits, hits])
  const graphRows = onlyGraph && status === 'ready' ? graph : graph.slice(0, onlyGraph ? limit : 4)
  const count = onlyGraph ? (kb.total ?? graph.length) : (recordSearch.total ?? hits.length)
  const more =
    status === 'ready'
      ? !!search.more
      : !pending && (onlyGraph ? graph.length > graphRows.length : hits.length > visible.length)
  const shown = visible.length + graphRows.length
  const waiting = pending || (!shown && kb.pending)
  function openNode(id: string) {
    history.remember(query)
    location.hash = '#/knowledge?node=' + encodeURIComponent(id)
  }
  const heading = error
    ? 'Check your search'
    : waiting
      ? status === 'indexing'
        ? related
          ? 'Finding related results locally…'
          : 'Updating search index…'
        : 'Searching…'
      : browsing
        ? previous.length
          ? 'Recently opened'
          : 'Recently updated'
        : !onlyGraph && graphRows.length
          ? count
            ? count + (count === 1 ? ' record' : ' records')
            : 'Knowledge matches'
          : count + (count === 1 ? ' result' : ' results')
  const remember = useEffectEvent(() => {
    if (visible.some((h) => h.entry.row.id === opened)) history.remember(query)
  })
  useEffect(() => {
    if (opened) remember()
  }, [opened])
  useEffect(() => {
    if (!browsing) setRecent(history.ids)
    else setCurrent('')
  }, [browsing, history.ids])
  useEffect(() => {
    expand(50)
    list.current?.scrollTo(0, 0)
  }, [query, tab, filters, order, related, library.me, criteria.after, criteria.before])
  useReadingView({
    page: 'search',
    layout: tab,
    rows: visible.map((h) => h.entry.row),
    filters: index.choices.filter((c) => criteria[c.field] === c.value).map((c) => c.label),
    summary: { searchResults: browsing ? visible.length : count },
  })
  function move(direction: number) {
    const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-row-title]') ?? [])
    const pos = buttons.findIndex((el) => el === document.activeElement)
    if (pos === 0 && direction < 0) return input.current?.focus()
    const next = pos < 0 && direction < 0 ? buttons.at(-1) : buttons[pos + direction]
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
  }
  function activate(direction: number) {
    if (waiting && !visible.length) {
      queued.current = { query, direction }
      return
    }
    if (direction) move(direction)
    else if (visible.length) open(visible[0].entry.row)
    else if (graphRows.length) openNode(graphRows[0].node.id)
  }
  const resume = useEffectEvent(() => {
    const action = queued.current
    if (!action || (waiting && !visible.length && action.query === query)) return
    queued.current = null
    if (action.query === query && document.activeElement === input.current) activate(action.direction)
  })
  useEffect(() => {
    resume()
  }, [query, waiting, shown])
  function reset() {
    setQuery('')
    select('All')
    filter(defaults)
    sort('Relevance')
    setRelated(false)
    input.current?.focus()
  }
  return (
    <Panel
      data-cached={search.cached || undefined}
      data-engine={status === 'ready' ? 'meilisearch' : status}
      className="ws-search"
      aria-label="Workspace search"
    >
      <header className="topbar line">
        <Button variant="quiet" className="mobile" aria-label="Open navigation" onClick={show}>
          <Menu />
        </Button>
        <SearchInput
          input={input}
          today={today}
          value={query}
          change={setQuery}
          choices={index.choices}
          nodeTypes={kb.nodeTypes}
          invalid={!!error}
          filters={filters}
          apply={({ field, value }) => filter({ ...filters, [field]: value })}
          move={activate}
          submit={() => activate(0)}
        />
        <OperatorHelp
          knowledge={onlyGraph}
          choices={index.choices}
          me={library.me}
          identify={library.identify}
          insert={(value) => {
            const next = [query.trim(), value].filter(Boolean).join(' ')
            if (next.length <= 512) setQuery(next)
            input.current?.focus()
          }}
        />
        <SavedSearches {...savedProps} settings={settings} current={current} select={setCurrent} />
        {bell}
      </header>
      <div className="line ws-tools">
        <Switcher
          fit
          label="Result type"
          options={tabs}
          value={tab}
          onChange={(next) => {
            select(next)
            if (next === 'Knowledge') filter(defaults)
          }}
          panelId={panel}
          count={
            browsing || pending || onlyGraph
              ? undefined
              : (name) => (name === 'Knowledge' ? undefined : counts[name])
          }
        />
        {!onlyGraph && (
          <SearchFilters
            choices={index.choices}
            filters={filters}
            change={(patch) => filter({ ...filters, ...patch })}
          />
        )}
        <Field className="line ws-related">
          <Toggle checked={related} onChange={(e) => setRelated(e.target.checked)} />
          Include related results
        </Field>
        {!browsing && !onlyGraph && (
          <Select
            className="end"
            label="Sort results"
            triggerIcon={<ArrowDownUp />}
            value={order}
            options={['Relevance', 'Last updated'].map((value) => ({
              value,
              label: value,
            }))}
            onChange={sort}
          />
        )}
      </div>
      <div
        className="ws-found"
        data-invalid={!!error}
        id={panel}
        role="tabpanel"
        aria-label={tab}
        ref={list}
        onKeyDown={(e) => {
          if (
            e.defaultPrevented ||
            e.altKey ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            !(e.target as Element).closest('[data-row-title]')
          )
            return
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          move(e.key === 'ArrowDown' ? 1 : -1)
        }}
      >
        {browsing && !!library.saved.length && (
          <>
            <div className="line ws-heading">Saved searches</div>
            <SavedList {...savedProps} />
          </>
        )}
        {browsing && !!history.queries.length && (
          <>
            <div className="line ws-heading">
              Recent searches
              <Button variant="quiet" className="end" onClick={history.clear}>
                Clear
              </Button>
            </div>
            {history.queries.map((text) => (
              <Button
                className="line ws-again"
                key={text}
                onClick={() => {
                  setQuery(text)
                  input.current?.focus()
                }}
              >
                <TwoToneIcon {...workspaceGlyphs.resume} size={16} />
                <span className="clip">{text}</span>
              </Button>
            ))}
          </>
        )}
        <div className="line ws-heading">
          <span role="status">{heading}</span>
          {!!shown && (
            <small className="line end">
              <KeyboardShortcut keys={['↑', '↓']} /> Navigate
              {!onlyGraph && (
                <>
                  <KeyboardShortcut keys={['Space']} /> Preview
                </>
              )}{' '}
              <KeyboardShortcut keys={['Enter']} /> Open
            </small>
          )}
        </div>
        {status === 'fallback' && (
          <small role="status" className="line ws-heading">
            {related
              ? 'Related results unavailable. Showing browser keyword matches.'
              : 'Meilisearch unavailable. Showing browser keyword matches.'}
          </small>
        )}
        {!waiting && !shown && (
          <EmptyState variant="page">
            <TwoToneIcon {...workspaceGlyphs.search} size="auto" />
            <h2 role={error ? 'alert' : undefined}>
              {error || (items.length ? 'No matching records' : 'No records to search yet')}
            </h2>
            {!!items.length && (
              <Button variant="pill" onClick={reset}>
                Clear search and filters
              </Button>
            )}
          </EmptyState>
        )}
        {visible.map(({ entry, terms }, i) => {
          const { row, code } = entry
          const snippet = snippets[i]
          const project = index.byId.get(row.projectId)
          const kind = row.kind === 'risk' ? (row.category ?? 'Risk') : names[row.kind]
          return (
            <div className="line ws-row" key={row.id} {...rowProps(row)}>
              <small className="clip ws-code">{highlight(code, terms)}</small>
              <Glyph item={row} />
              <Button data-row-title className="ws-title" onClick={() => preview(row)}>
                <span className="clip">{highlight(row.title || 'Untitled', terms)}</span>
                {snippet && <small>{highlight(snippet, terms)}</small>}
              </Button>
              {project && snippet !== project.title && (
                <small className="clip ws-project">{project.title}</small>
              )}
              <small className="clip ws-kind">{kind}</small>
            </div>
          )
        })}
        {!onlyGraph && kb.status === 'fallback' && (
          <small role="status" className="line ws-heading">
            Knowledge is showing local keyword matches.
          </small>
        )}
        {!onlyGraph && !!graphRows.length && (
          <div className="line ws-heading">
            Knowledge
            <Button variant="quiet" className="end" onClick={() => select('Knowledge')}>
              View all {kb.total ?? kb.hits.length}
            </Button>
          </div>
        )}
        {graphRows.map(({ node, detail, terms }) => (
          <Button
            key={'kb:' + node.id}
            className="line ws-row ws-knowledge"
            data-row-title
            onClick={() => openNode(node.id)}
          >
            <small className="clip ws-code">{node.group}</small>
            {node.row ? <Glyph item={node.row} /> : <TwoToneIcon {...workspaceGlyphs.knowledge} size={16} />}
            <span className="ws-title">
              <span className="clip">{highlight(node.label, terms)}</span>
              {detail !== node.label && <small>{highlight(detail, terms)}</small>}
            </span>
            <small className="clip ws-kind">{node.type}</small>
          </Button>
        ))}
        {!browsing && more && (
          <Button
            variant="pill"
            className="ws-more"
            aria-busy={search.loadingMore}
            aria-label={search.loadingMore ? 'Loading results' : undefined}
            disabled={search.loadingMore}
            onClick={search.more ?? (() => expand(limit + 50))}
          >
            {search.loadingMore ? (
              <LoadingIndicator />
            ) : search.retry ? (
              'Retry loading results'
            ) : (
              'Show more results'
            )}
          </Button>
        )}
      </div>
    </Panel>
  )
}
