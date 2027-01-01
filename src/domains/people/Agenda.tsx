import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { CornerDownLeft, Plus, X } from 'lucide-react'
import { Button, Checkbox, Input, Panel, Tooltip } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import type { Topic } from './meetingNotes'

type Props = {
  topics: Topic[]
  growth: RecordItem[]
  open: (r: RecordItem) => void
  onChange: (topics: Topic[]) => void
}

export function Agenda({ topics, growth, open, onChange }: Props) {
  const [text, type] = useState('')
  const add = (title: string) => onChange([...topics, { title: title.trim(), done: false }])
  const suggestions = growth.filter((g) => !topics.some((t) => t.title === g.title))
  return (
    <Panel className="oo-section">
      <h2 className="line">
        <TwoToneIcon {...workspaceGlyphs.explorer} size="auto" />
        Agenda
        {!!topics.length && (
          <small>
            {topics.filter((t) => t.done).length}/{topics.length}
          </small>
        )}
      </h2>
      {topics.map((topic, i) => (
        <div className="line oo-point" key={i}>
          <Checkbox
            checked={topic.done}
            aria-label={topic.title}
            onChange={() => onChange(topics.map((t, j) => (i === j ? { ...t, done: !t.done } : t)))}
          />
          <span data-done={topic.done}>{topic.title}</span>
          <Button
            variant="quiet"
            className="end"
            aria-label={'Remove ' + topic.title}
            onClick={() => onChange(topics.filter((_, j) => j !== i))}
          >
            <X />
          </Button>
        </div>
      ))}
      <form
        className="line oo-new"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          add(text)
          type('')
        }}
      >
        <Plus />
        <Input
          variant="plain"
          value={text}
          onChange={(e) => type(e.target.value)}
          aria-label="Talking point"
          placeholder="Add a talking point"
        />
        {!!text.trim() && (
          <Button type="submit" variant="quiet">
            Add <CornerDownLeft />
          </Button>
        )}
      </form>
      {suggestions.map((g) => (
        <div key={g.id} className="line oo-suggestion">
          <TwoToneIcon {...workspaceGlyphs.growth} size="auto" />
          <Tooltip data-record-link={g.id} onClick={() => open(g)} className="clip" hint={g.title}>
            {g.title}
          </Tooltip>
          <Button
            variant="quiet"
            className="end"
            aria-label={'Add to agenda: ' + g.title}
            onClick={() => add(g.title)}
          >
            <Plus /> Add<span>to agenda</span>
          </Button>
        </div>
      ))}
    </Panel>
  )
}
