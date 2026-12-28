import { Box, CircleDot, Tag, User } from 'lucide-react'
import { useId, useState, type RefObject } from 'react'
import { SearchField } from '../../../design-system/primitives'
import { MentionPicker } from '../../../design-system/primitives/WritingMenus'
import { fields, type Choice } from './query'

const icons = { person: User, project: Box, status: CircleDot, label: Tag }

type Props = {
  input: RefObject<HTMLInputElement | null>
  value: string
  change: (text: string) => void
  choices: Choice[]
  apply: (choice: Choice) => void
  move: (direction: number) => void
  submit: () => void
}

export function SearchInput({ input, value, change, choices, apply, move, submit }: Props) {
  const id = useId()
  const [active, highlight] = useState(0)
  const [suggest, show] = useState(false)
  const token = suggest && value.match(/(?:^|\s)@([^@\s]*)$/u)
  const options = token
    ? choices.filter((c) => c.label.toLowerCase().includes(token[1].toLowerCase())).slice(0, 8)
    : []
  const index = Math.min(active, options.length - 1)
  function pick(choice: Choice) {
    if (!token) return
    show(false)
    change(value.slice(0, token.index).trimEnd())
    apply(choice)
    input.current?.focus()
  }
  return (
    <div className="ws-input">
      <SearchField
        ref={input}
        autoFocus
        data-find-in-view
        maxLength={512}
        autoComplete="off"
        spellCheck={false}
        label="Search workspace"
        placeholder="Search by title, ID or keyword, or type @ to filter"
        value={value}
        aria-controls={options.length ? id : undefined}
        aria-activedescendant={options.length ? id + index : undefined}
        aria-autocomplete="list"
        onBlur={() => show(false)}
        onChange={(e) => {
          change(e.target.value)
          highlight(0)
          show(e.target.selectionStart === e.target.value.length)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
          if (e.key === 'Escape') {
            e.preventDefault()
            if (options.length) show(false)
            else if (value) change('')
            else input.current?.blur()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (e.repeat) return
            if (options.length) pick(options[index])
            else submit()
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const direction = e.key === 'ArrowDown' ? 1 : -1
            if (options.length) highlight((index + direction + options.length) % options.length)
            else move(direction)
          }
        }}
      />
      {!!options.length && (
        <div className="ds-popover vx-writing-layer ws-choices" onMouseDown={(e) => e.preventDefault()}>
          <MentionPicker
            id={id}
            label="Filter results"
            active={index}
            choose={highlight}
            items={options.map((choice) => {
              const Icon = icons[choice.field]
              return {
                label: choice.label,
                hint: fields[choice.field],
                icon: <Icon />,
                run: () => pick(choice),
              }
            })}
          />
        </div>
      )}
    </div>
  )
}
