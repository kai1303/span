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
import { ArrowDownUp, Clock3, Menu, SearchX } from 'lucide-react'
import { useRecordRows } from '../../../collections/useRecordRows'
import { Glyph } from '../../../Controls'
import {
  Button,
  EmptyState,
  Field,
  Toggle,
  KeyboardShortcut,
  Panel,
  Select,
  Switcher,
} from '../../../design-system/primitives'
import { useReadingView } from '../../../readingView'
import { names, type RecordItem } from '../../../workspace'
import type { useSearchHistory } from './history'
import { defaults, excerpt, results, scopes, searchIndex, type Scope } from './query'
import { SearchFilters } from './SearchFilters'
import { useMeili } from './useMeili'
import { SearchInput } from './SearchInput'
import './search.css'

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

export function SearchPage({ revision, items, input, history, opened, show, bell, open, preview }: Props) {
  const panel = useId()
  const list = useRef<HTMLDivElement>(null)
  const rowProps = useRecordRows()
  const [query, setQuery] = useState('')
  const [related, setRelated] = useState(false)
  const queued = useRef<{ query: string; direction: number } | null>(null)
  const { matches, pending, status } = useMeili(query, revision, related)
  const [tab, select] = useState<Scope>('All')
  const [filters, filter] = useState(defaults)
  const [order, sort] = useState('Relevance')
  const [limit, expand] = useState(50)
  // Opening a preview should not move the row out from under the pointer.
  const [recent, setRecent] = useState(history.ids)
  const index = useMemo(() => searchIndex(items), [items])
  const browsing = !query.trim() && !Object.values(filters).some(Boolean) && tab === 'All'
  const { counts, hits } = useMemo(
    () => results(index, query, filters, tab, browsing || order === 'Last updated', matches, related),
    [index, query, filters, tab, browsing, order, matches, related],
  )
  const previous = browsing ? recent.flatMap((id) => hits.find((h) => h.entry.row.id === id) ?? []) : []
  const visible = previous.length ? previous.slice(0, 10) : hits.slice(0, browsing ? 10 : limit)
  const heading = pending
    ? status === 'indexing'
      ? related
        ? 'Finding related results locally…'
        : 'Updating search index…'
      : 'Searching…'
    : browsing
      ? previous.length
        ? 'Recently opened'
        : 'Recently updated'
      : hits.length + (hits.length === 1 ? ' result' : ' results')
  const remember = useEffectEvent(() => {
    if (visible.some((h) => h.entry.row.id === opened)) history.remember(query)
  })
  useEffect(() => {
    if (opened) remember()
  }, [opened])
  useEffect(() => {
    if (!browsing) setRecent(history.ids)
  }, [browsing, history.ids])
  useEffect(() => {
    expand(50)
    list.current?.scrollTo(0, 0)
  }, [query, tab, filters, order, related])
  useReadingView({
    page: 'search',
    layout: tab,
    rows: visible.map((h) => h.entry.row),
    filters: index.choices.filter((c) => filters[c.field] === c.value).map((c) => c.label),
    summary: { searchResults: browsing ? visible.length : hits.length },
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
    if (!visible.length && pending) {
      queued.current = { query, direction }
      return
    }
    if (direction) move(direction)
    else if (visible.length) open(visible[0].entry.row)
  }
  const resume = useEffectEvent(() => {
    const action = queued.current
    if (!action || (pending && !visible.length && action.query === query)) return
    queued.current = null
    if (action.query === query && document.activeElement === input.current) activate(action.direction)
  })
  useEffect(() => {
    resume()
  }, [query, pending, visible.length])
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
          value={query}
          change={setQuery}
          choices={index.choices}
          apply={({ field, value }) => filter({ ...filters, [field]: value })}
          move={activate}
          submit={() => activate(0)}
        />
        {bell}
      </header>
      <div className="line ws-tools">
        <Switcher
          fit
          label="Result type"
          options={scopes}
          value={tab}
          onChange={select}
          panelId={panel}
          count={browsing || pending ? undefined : (name) => counts[name]}
        />
        <SearchFilters
          choices={index.choices}
          filters={filters}
          change={(patch) => filter({ ...filters, ...patch })}
        />
        <Field className="line ws-related">
          <Toggle checked={related} onChange={(e) => setRelated(e.target.checked)} />
          Include related results
        </Field>
        {!browsing && (
          <Select
            className="end"
            label="Sort results"
            triggerIcon={<ArrowDownUp />}
            value={order}
            options={['Relevance', 'Last updated'].map((value) => ({ value, label: value }))}
            onChange={sort}
          />
        )}
      </div>
      <div
        className="ws-found"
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
                <Clock3 />
                <span className="clip">{text}</span>
              </Button>
            ))}
          </>
        )}
        <div className="line ws-heading">
          <span role="status">{heading}</span>
          {!!visible.length && (
            <small className="line end">
              <KeyboardShortcut keys={['↑', '↓']} /> Navigate
              <KeyboardShortcut keys={['Space']} /> Preview <KeyboardShortcut keys={['Enter']} /> Open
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
        {!pending && !visible.length && (
          <EmptyState variant="page">
            <SearchX />
            <h2>{items.length ? 'No matching records' : 'No records to search yet'}</h2>
            {!!items.length && (
              <Button variant="pill" onClick={reset}>
                Clear search and filters
              </Button>
            )}
          </EmptyState>
        )}
        {visible.map(({ entry, terms }) => {
          const { row, code } = entry
          const snippet = excerpt(entry, terms)
          const project = index.byId.get(row.projectId)
          const kind = row.kind === 'risk' ? (row.category ?? 'Risk') : names[row.kind]
          return (
            <div className="line ws-row" key={row.id} {...rowProps(row)}>
              <small className="clip ws-code">{highlight(code, terms)}</small>
              <Glyph item={row} />
              <Button data-row-title className="ws-title" onClick={() => preview(row)}>
                <span className="clip">{highlight(row.title || 'Untitled', terms)}</span>
                {snippet && <small className="clip">{highlight(snippet, terms)}</small>}
              </Button>
              {project && snippet !== project.title && (
                <small className="clip ws-project">{project.title}</small>
              )}
              <small className="clip ws-kind">{kind}</small>
            </div>
          )
        })}
        {!browsing && hits.length > visible.length && (
          <Button variant="pill" className="ws-more" onClick={() => expand(limit + 50)}>
            Show more results
          </Button>
        )}
      </div>
    </Panel>
  )
}
