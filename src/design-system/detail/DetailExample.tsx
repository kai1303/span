import { useRef, useState } from 'react'
import { Eye, TextCursorInput } from 'lucide-react'
import { Button, Panel } from '../primitives'
import { type ActivityEvent, InlineText, Peek } from './index'
import { IssueActivity } from './IssueActivity'
import { IssueTools } from './IssueTools'
import { TaskProperties } from '../TaskProperties'
import { draftItem, type RecordItem } from '../../workspace'
import './example.css'

const sample = {
  title: 'Update the search index',
  description: 'Index the latest documents and verify that the search results include recent changes.',
}

function sampleIssue(): RecordItem {
  const body = 'Verify search results and check index latency.\n'
  return {
    ...draftItem('issue'),
    attachments: [{ name: 'checklist.txt', size: body.length, base64: btoa(body) }],
  }
}

export function DetailExample() {
  const editor = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState(sample)
  const [saved, save] = useState(sample)
  const [events] = useState<ActivityEvent[]>(() => [
    { id: 'created', at: Date.now() - 600000, body: 'You created this task' },
  ])
  const [data, setData] = useState<RecordItem>(sampleIssue)
  const patch = (fields: Partial<RecordItem>) => setData((prev) => ({ ...prev, ...fields }))
  const [preview, show] = useState(false)

  return (
    <Panel id="inline-editing" aria-labelledby="inline-heading">
      <div className="line lib-head">
        <TextCursorInput />
        <h2 id="inline-heading">Inline editing</h2>
        <Button variant="action" className="end" onClick={() => show(true)} aria-haspopup="dialog">
          <Eye /> Preview
        </Button>
      </div>
      <div className="pane ds-detail-example" ref={editor}>
        <InlineText
          heading
          label="Title"
          placeholder="Add a title"
          value={draft.title}
          onChange={(title) => setDraft({ ...draft, title })}
          onCommit={() => save(draft)}
        />
        <InlineText
          label="Description"
          placeholder="Add a description…"
          value={draft.description}
          onChange={(description) => setDraft({ ...draft, description })}
          onCommit={() => save(draft)}
        />
        <TaskProperties layout="inline" item={data} items={[]} update={patch} />
        <IssueTools data={data} update={patch} />
        <IssueActivity changes={events} data={data} update={patch} />

        <div className="line foot">
          <small role="status">
            {saved !== draft ? 'Editing…' : saved === sample ? 'Sample issue' : 'Updated in this preview'}
          </small>
          <Button
            variant="quiet"
            className="end"
            onClick={() => {
              setDraft(sample)
              save(sample)
              setData(sampleIssue())
            }}
          >
            Reset
          </Button>
        </div>
      </div>
      {preview && (
        <Peek
          title={draft.title || 'Untitled'}
          description={draft.description}
          identifier="ENG-42"
          status="In progress"
          detail="Engineering"
          onClose={() => show(false)}
          onOpen={() => {
            show(false)
            requestAnimationFrame(() => editor.current?.querySelector('textarea')?.focus())
          }}
        />
      )}
    </Panel>
  )
}
