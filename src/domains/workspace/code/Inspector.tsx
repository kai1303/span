import { useState } from 'react'
import { motion } from 'motion/react'
import { X } from 'lucide-react'
import { codeKind } from './codeKind'
import { Button, Panel, Switcher, Tooltip, useControlMotion } from '../../../design-system'
import { SourcePane } from './SourcePane'
import type { SourceInteraction } from './useSourceNavigation'
import type { Entry, Model, trace } from './projection'

export function locationOf(entry: Entry) {
  const { file, symbol } = entry
  return file ? file.path + (symbol ? ':' + symbol.line : '') : entry.folder
}

export function EntryList({
  rows,
  model,
  pick,
  selected,
  notes,
}: {
  rows: Entry[]
  model: Model
  pick: (id: string) => void
  selected?: string
  notes?: Map<string, string>
}) {
  const [limit, more] = useState(60)
  return (
    <>
      {rows.slice(0, limit).map((row) => (
        <Button
          className="line cg-row"
          key={row.id}
          onClick={() => pick(row.id)}
          aria-pressed={selected === undefined ? undefined : selected === row.id}
        >
          <span className="cg-dot" style={{ backgroundColor: model.groups.get(row.folder) }} />
          <span className="cg-link">
            {row.name}
            {row.file && (
              <small>
                {row.symbol && selected === undefined ? model.names.get(row.folder) : locationOf(row)}
              </small>
            )}
          </span>
          {notes?.has(row.id) && <small>{notes.get(row.id)}</small>}
        </Button>
      ))}
      {rows.length > limit && (
        <Button variant="quiet" onClick={() => more((n) => n + 60)}>
          Show more · {rows.length - limit} remaining
        </Button>
      )}
    </>
  )
}

export function Inspector({
  repo,
  commit,
  entry,
  model,
  connections,
  pick,
  interaction,
  drill,
  impact,
  toggle,
  close,
}: {
  repo: string
  commit: string
  entry: Entry
  model: Model
  connections: ReturnType<typeof trace>
  pick: (id: string) => void
  interaction: SourceInteraction
  drill?: (entry: Entry, target: 'Files' | 'Symbols') => void
  impact: boolean
  toggle: (value: boolean) => void
  close: () => void
}) {
  const { update } = useControlMotion()
  const { incoming, outgoing, affected } = connections
  const symbol = entry.symbol
  const [tab, select] = useState<'Source' | 'Connections'>(symbol ? 'Source' : 'Connections')
  const source = !!symbol && !impact && tab === 'Source'
  const tests: string[] = [],
    code: string[] = []
  const notes = new Map<string, string>()
  for (const { path, distance } of affected) {
    const row = model.entries.get(path)!
    const isTest = row.symbol?.test ?? row.file?.symbols.some((s) => s.test)
    ;(isTest ? tests : code).push(path)
    notes.set(path, distance === 1 ? 'Direct' : distance + ' hops')
  }
  const list = (label: string, ids: string[]) =>
    ids.length ? (
      <Panel aria-label={label} className="cg-section">
        <h3>
          {label} <small>{ids.length}</small>
        </h3>
        <EntryList
          model={model}
          rows={ids.map((id) => model.entries.get(id)!)}
          pick={pick}
          notes={impact ? notes : undefined}
        />
      </Panel>
    ) : null
  const { icon: Icon, label: kind } = codeKind(entry)!
  const count = model.members.get(entry.id)?.length ?? entry.children.length
  return (
    <Panel aria-label="Code inspector" className="cg-inspector" data-source={source}>
      <motion.div key={entry.id} {...update}>
        <div className="line cg-kind">
          <Icon style={{ color: model.groups.get(entry.folder) }} />
          {symbol && <h2>{entry.name}</h2>}
          <small>{kind}</small>
          <Tooltip
            variant="quiet"
            className="end"
            aria-label="Close inspector"
            hint="Close inspector"
            onClick={close}
          >
            <X />
          </Tooltip>
        </div>
        {!symbol && <h2>{entry.name}</h2>}
        {entry.file && (
          <>
            <small className="cg-path">{locationOf(entry)}</small>
            {!source && (
              <div className="line cg-owner">
                <small>Owner</small>
                <span>{entry.file.owners.join(', ') || 'Unlisted'}</span>
              </div>
            )}
          </>
        )}
        {!symbol && drill && (
          <div className="line cg-drill">
            {count > 0 && (
              <Button variant="action" onClick={() => drill(entry, 'Symbols')}>
                Explore {count} {count === 1 ? 'symbol' : 'symbols'}
              </Button>
            )}
            {!entry.file && (
              <Button variant="quiet" onClick={() => drill(entry, 'Files')}>
                Browse {entry.children.length} {entry.children.length === 1 ? 'file' : 'files'}
              </Button>
            )}
          </div>
        )}
      </motion.div>
      <Switcher
        label="Code relationships"
        options={
          symbol ? (['Source', 'Connections', 'Impact'] as const) : (['Connections', 'Impact'] as const)
        }
        value={impact ? 'Impact' : tab}
        optionLabel={(name) => (name === 'Impact' ? 'Impact · ' + affected.length : name)}
        optionAriaLabel={(name) => name}
        onChange={(name) => {
          if (name !== 'Impact') select(name)
          toggle(name === 'Impact')
        }}
      />
      {source ? (
        <SourcePane
          key={repo + commit + entry.id}
          entry={entry}
          repo={repo}
          commit={commit}
          model={model}
          interaction={interaction}
        />
      ) : (
        <motion.div key={entry.id + impact} {...update}>
          {impact ? (
            <>
              {list('Potentially affected', code)}
              {list('Related tests', tests)}
              {!affected.length && <small className="cg-empty">No upstream references in this index.</small>}
            </>
          ) : (
            <>
              {list(symbol ? 'Called by' : entry.file ? 'Imported by' : 'Used by', incoming)}
              {list(symbol ? 'Calls' : entry.file ? 'Imports' : 'Depends on', outgoing)}
              {!incoming.length && !outgoing.length && (
                <small className="cg-empty">
                  No resolved {symbol ? 'calls' : entry.file ? 'imports' : 'dependencies'} in this index.
                </small>
              )}
            </>
          )}
        </motion.div>
      )}
    </Panel>
  )
}
