import { useState } from 'react'
import { Copy, Plus } from 'lucide-react'
import { Button, Dropdown } from '../design-system/primitives'
import type { DetailProps } from '../domains/contracts'
import type { RecordItem } from '../workspace'

export function CopyReport({ item }: { item: RecordItem }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText([item.title, item.body].join('\n\n'))
      setMessage('Copied')
    } catch {
      setMessage('Copy unavailable')
    }
  }
  return (
    <Button variant="pill" onClick={copy} aria-live="polite">
      <Copy />
      {message || 'Copy report'}
    </Button>
  )
}

const projectActions = [
  ['issue', 'Task'],
  ['decision', 'Decision'],
  ['commitment', 'Commitment'],
  ['meeting', 'Meeting'],
  ['document', 'Document'],
  ['link', 'Link'],
] as const

export function AddRelated({ item, create }: DetailProps) {
  if (item.kind === 'objective')
    return (
      <Button variant="pill" onClick={() => create('project', { objectiveId: item.id })}>
        <Plus />
        Project
      </Button>
    )
  if (item.kind === 'project')
    return (
      <Dropdown
        className="quiet"
        label="Add to project"
        trigger={
          <>
            <Plus />
            Add to project
          </>
        }
        options={projectActions.map(([value, label]) => ({ value, label }))}
        onSelect={(kind) => create(kind, { projectId: item.id })}
      />
    )
  return null
}
