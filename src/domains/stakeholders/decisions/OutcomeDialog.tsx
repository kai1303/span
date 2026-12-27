import { useState } from 'react'
import { DraftDialog, Field, TextArea } from '../../../design-system'
import type { RecordItem } from '../../../workspace'
import { recordOutcome } from './decisions'

type Props = { item: RecordItem; save: (item: RecordItem) => Promise<void>; close: () => void }

export function OutcomeDialog({ item, save, close }: Props) {
  const [text, setText] = useState(item.rationale ?? '')
  return (
    <DraftDialog
      title="Record outcome"
      close={close}
      size="compact"
      className="ds-draft-fields"
      dirty={text !== (item.rationale ?? '')}
      disabled={!text.trim()}
      action="Record outcome"
      onSave={() => save(recordOutcome(item, text))}
    >
      <h2>{item.title}</h2>
      <Field className="em-field">
        Outcome and rationale
        <TextArea
          required
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="What was decided, and why?"
        />
      </Field>
      <small>This marks the decision as completed and adds it to the decision log.</small>
    </DraftDialog>
  )
}
