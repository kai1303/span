import { useEffect, useState } from 'react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Bookmark, Trash2 } from 'lucide-react'
import { Button, Input, Popover, Tooltip, toast } from '../../../design-system/primitives'
import { endpoint } from '../repository'
import { defaults, scopes, type Filters, type Scope } from './query'

type Settings = {
  query: string
  tab: Scope | 'Knowledge'
  filters: Filters
  order: string
  related: boolean
}
export type Saved = Settings & { name: string }
type Preferences = { saved: Saved[]; me: string }
const key = 'span.search.saved.v1:' + endpoint

function valid(entry: Saved) {
  return (
    entry &&
    typeof entry.name === 'string' &&
    entry.name.trim() &&
    typeof entry.query === 'string' &&
    entry.query.length <= 512 &&
    [...scopes, 'Knowledge'].includes(entry.tab) &&
    ['Last updated', 'Relevance'].includes(entry.order) &&
    typeof entry.related === 'boolean' &&
    entry.filters &&
    Object.keys(entry.filters).length === Object.keys(defaults).length &&
    Object.keys(defaults).every((field) => typeof entry.filters[field as keyof Filters] === 'string')
  )
}

function read(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(value?.saved))
      return { saved: value.saved.filter(valid), me: typeof value.me === 'string' ? value.me : '' }
  } catch {
    // A blocked store should leave ordinary search usable.
  }
  return { saved: [], me: '' }
}

export function useSavedSearches() {
  const [prefs, set] = useState(read)
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!event.key || event.key === key) set(read())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  function write(next: Preferences) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      set(next)
      return true
    } catch {
      toast.error('Could not save search settings in this browser.')
      return false
    }
  }
  return {
    ...prefs,
    identify: (me: string) => write({ ...prefs, me }),
    remove: (name: string) => write({ ...prefs, saved: prefs.saved.filter((s) => s.name !== name) }),
    save: (entry: Saved, previous?: string) =>
      write({ ...prefs, saved: [entry, ...prefs.saved.filter((s) => s.name !== previous)] }),
  }
}

type Props = {
  library: ReturnType<typeof useSavedSearches>
  restore: (search: Saved) => void
}

export function SavedList({ library, restore }: Props) {
  const [removing, confirm] = useState('')
  return library.saved.map((entry) => (
    <div className="line ws-saved-row" key={entry.name}>
      <Button className="line ws-again" aria-label={'Run ' + entry.name} onClick={() => restore(entry)}>
        <TwoToneIcon {...workspaceGlyphs.saved} size={16} />
        <span className="clip">{entry.name}</span>
        <small className="end">{entry.tab}</small>
      </Button>
      {removing === entry.name ? (
        <>
          <Button variant="quiet" onClick={() => confirm('')}>
            Cancel
          </Button>
          <Button
            variant="pill"
            onClick={() => {
              library.remove(entry.name)
              confirm('')
            }}
          >
            Delete
          </Button>
        </>
      ) : (
        <Tooltip
          variant="quiet"
          hint={'Delete ' + entry.name}
          aria-label={'Delete ' + entry.name}
          onClick={() => confirm(entry.name)}
        >
          <Trash2 />
        </Tooltip>
      )}
    </div>
  ))
}

function SaveForm({
  settings,
  previous,
  library,
  done,
}: {
  settings: Settings
  previous?: string
  library: Props['library']
  done: (name: string) => void
}) {
  const [value, change] = useState(previous ?? settings.query.trim().slice(0, 80))
  const name = value.trim()
  const duplicate = library.saved.some(
    (s) => s.name !== previous && s.name.toLowerCase() === name.toLowerCase(),
  )
  function save(update: boolean) {
    if (library.save({ ...settings, name }, update ? previous : undefined)) done(name)
  }
  return (
    <form
      className="ws-save"
      onSubmit={(e) => {
        e.preventDefault()
        if (name && !duplicate) save(!!previous)
      }}
    >
      <Input
        autoFocus
        aria-label="Search name"
        placeholder="Name this search"
        maxLength={80}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => change(e.target.value)}
      />
      {duplicate && <small role="alert">That name is already in use.</small>}
      <div className="line">
        {previous && (
          <Button
            variant="quiet"
            disabled={!name || duplicate || name.toLowerCase() === previous.toLowerCase()}
            onClick={() => save(false)}
          >
            Save as new
          </Button>
        )}
        <Button variant="primary" className="end" type="submit" disabled={!name || duplicate}>
          {previous ? 'Update search' : 'Save search'}
        </Button>
      </div>
    </form>
  )
}

export function SavedSearches({
  library,
  restore,
  settings,
  current,
  select,
}: Props & { settings?: Settings; current: string; select: (name: string) => void }) {
  const previous = settings ? library.saved.find((entry) => entry.name === current)?.name : undefined
  return (
    <Popover
      label="Saved searches"
      title="Saved searches"
      className="quiet"
      align="end"
      surface="ds-panel ws-search-menu"
      trigger={
        <>
          <Bookmark />
          <span className="ws-save-label">
            {previous ? 'Update search' : settings ? 'Save search' : 'Saved searches'}
          </span>
        </>
      }
    >
      {(close) => (
        <>
          {settings && (
            <SaveForm
              settings={settings}
              previous={previous}
              library={library}
              done={(name) => {
                select(name)
                close()
              }}
            />
          )}
          {!!library.saved.length && (
            <>
              <strong>Saved searches</strong>
              <SavedList
                library={library}
                restore={(entry) => {
                  close()
                  restore(entry)
                }}
              />
            </>
          )}
          <small>
            {!settings && !library.saved.length ? 'Enter a search or choose filters to save a search. ' : ''}
            Saved in this browser for this workspace.
          </small>
        </>
      )}
    </Popover>
  )
}
