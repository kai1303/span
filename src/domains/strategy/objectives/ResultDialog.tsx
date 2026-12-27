import { useState } from 'react'
import { DraftDialog, Field, Input } from '../../../design-system'
import { draftChanged } from '../../../design-system/draftChanges'
import type { RecordItem } from '../../../workspace'
import { blankResult, ResultFields } from './ResultFields'
import { results } from './model'
import { objectiveProgress, validate } from '../domain'

export type Action = 'Add key result' | 'Check-in'
type Props = {
  item: RecordItem
  action: Action
  save: (item: RecordItem) => Promise<void>
  close: () => void
}

export function ResultDialog({ item, action, save, close }: Props) {
  const [draft, set] = useState(item)
  const [baseline] = useState(blankResult)
  const [result, edit] = useState(baseline)
  const adding = action === 'Add key result'
  const change = (index: number, value?: number) =>
    set(
      index === 0
        ? { ...draft, value }
        : { ...draft, keyResults: draft.keyResults?.map((r, i) => (i === index - 1 ? { ...r, value } : r)) },
    )
  const next = adding ? { ...item, keyResults: [...(item.keyResults ?? []), result] } : draft
  const score = objectiveProgress(next)
  const unchanged =
    !adding &&
    results(item).every((row, i) => row.value === (i === 0 ? draft.value : draft.keyResults?.[i - 1].value))
  const sameTarget = adding && result.goal != null && result.goal === result.baseline
  return (
    <DraftDialog
      title={action}
      close={close}
      size="compact"
      className="ds-draft-fields"
      action={adding ? action : 'Save check-in'}
      dirty={adding ? draftChanged(baseline, result) : !unchanged}
      disabled={score == null || unchanged || sameTarget || (adding && !result.title.trim())}
      onSave={() => {
        validate(next, [])
        return save(next)
      }}
    >
      <h2>{item.title}</h2>
      <fieldset className="em-fields ok-inputs">
        {adding ? (
          <ResultFields result={result} update={edit} />
        ) : (
          results(draft).map((row, i) => (
            <Field key={i === 0 ? 'primary' : 'extra-' + row.id} className="em-field em-wide">
              {row.title} {row.unit && '(' + row.unit + ')'}
              <Input
                type="number"
                step="any"
                required
                value={row.value ?? ''}
                onChange={(e) => change(i, e.target.value === '' ? undefined : e.target.valueAsNumber)}
              />
            </Field>
          ))
        )}
      </fieldset>
      <small aria-live="polite">
        {sameTarget
          ? 'Choose a target different from the baseline.'
          : score == null
            ? 'Enter measurements to see progress.'
            : score + '% progress · Equal weight per key result'}
      </small>
    </DraftDialog>
  )
}
