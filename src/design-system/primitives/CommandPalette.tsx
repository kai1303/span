import { useId, useRef, useState, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Search } from 'lucide-react'
import { useControlMotion } from '../motion'
import { commandResults, type CommandEntry } from '../commands'
import { Modal } from './Modal'
import { Input } from './fields'
import { MotionButton } from './actions'
import { KeyboardShortcut } from './KeyboardShortcut'
import './command-palette.css'

type MenuRow = Pick<CommandEntry, 'label' | 'id'> & {
  icon: ReactNode
  shortcut?: readonly string[]
  caption?: string
  onSelect: () => void
  onEnter?: () => void
}

export type Command = CommandEntry & MenuRow

type Props = { commands: readonly Command[]; onClose: () => void; label?: string; placeholder?: string }
export function CommandPalette({
  commands,
  onClose,
  label = 'Command menu',
  placeholder = 'Type a command or search…',
}: Props) {
  const [query, setQuery] = useState('')
  const [index, highlight] = useState(0)
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { interactive, transition } = useControlMotion()
  const matches = useMemo(() => commandResults(commands, query), [commands, query])
  function search(value: string) {
    setQuery(value)
    highlight(0)
    if (list.current) list.current.scrollTop = 0
  }
  const rows: { heading: string; entry: MenuRow }[] = matches.length
    ? matches
    : [
        {
          heading: query.trim() ? 'Quick results for "' + query.trim() + '"' : '',
          entry: {
            id: 'empty',
            icon: <Search />,
            label: 'No results found',
            caption: query.trim() ? 'Clear search' : 'Close',
            onSelect: () => {
              if (!query.trim()) return onClose()
              search('')
              input.current?.focus()
            },
          },
        },
      ]
  const active = Math.min(index, rows.length - 1)
  function select(action: () => void) {
    if (matches.length) onClose()
    action()
  }
  useLayoutEffect(() => {
    const panel = list.current!
    if (active === 0) panel.scrollTop = 0
    else panel.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active, query])
  return (
    <Modal size="command" title={label} onClose={onClose}>
      <div className="ds-command-header">
        <Input
          variant="plain"
          ref={input}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-controls={id}
          aria-expanded="true"
          aria-activedescendant={id + '-' + active}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={placeholder}
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              const { onEnter, onSelect } = rows[active].entry
              if (!e.repeat) select(onEnter ?? onSelect)
              return
            }
            if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
            if (e.key === 'ArrowDown') highlight((active + 1) % rows.length)
            else if (e.key === 'ArrowUp') highlight((active + rows.length - 1) % rows.length)
            else if (e.key === 'Home' && !query) highlight(0)
            else if (e.key === 'End' && !query) highlight(rows.length - 1)
            else return
            e.preventDefault()
          }}
        />
        <MotionButton {...interactive} aria-label={'Close ' + label.toLowerCase()} onClick={onClose}>
          <KeyboardShortcut keys={['Esc']} />
        </MotionButton>
      </div>
      <div ref={list} className="ds-command-list" role="listbox" aria-label="Commands and results" id={id}>
        {rows.map(({ entry, heading }, i) => (
          <div role="presentation" key={entry.id}>
            {heading && (
              <div className="ds-command-group clip" role="presentation">
                {heading}
              </div>
            )}
            <div
              role="option"
              aria-selected={active === i}
              id={id + '-' + i}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && active !== i) highlight(i)
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(entry.onSelect)}
            >
              {active === i && (
                <motion.span
                  className="ds-command-highlight"
                  initial={{ opacity: 0.45 }}
                  animate={{ opacity: 1 }}
                  transition={transition}
                />
              )}
              {entry.icon}
              <span className="clip">{entry.label}</span>
              {entry.caption && <span className="ds-command-caption clip">{entry.caption}</span>}
              {entry.shortcut && <KeyboardShortcut keys={entry.shortcut} />}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
