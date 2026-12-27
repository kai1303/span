import { Plus, X } from 'lucide-react'
import { Button, Field, Input } from '../../../design-system'
import type { KeyResult, RecordItem } from '../../../workspace'

export const blankResult = (): KeyResult => ({ id: crypto.randomUUID(), title: '', baseline: 0 })
type ResultProps = { result: KeyResult; update: (next: KeyResult) => void; primary?: boolean }
export function ResultFields({ result, update, primary }: ResultProps) {
  function number(key: 'baseline' | 'value' | 'goal', label: string) {
    return (
      <Field className="em-field">
        {label}
        <Input
          type="number"
          required
          step="any"
          value={result[key] ?? ''}
          onChange={(e) =>
            update({ ...result, [key]: e.target.value === '' ? undefined : e.target.valueAsNumber })
          }
        />
      </Field>
    )
  }
  return (
    <>
      <Field className="em-field em-wide">
        Key result name
        <Input
          required={!primary}
          maxLength={500}
          value={result.title}
          placeholder={primary ? 'Primary measurement' : 'e.g. Checkout failure rate'}
          onChange={(e) => update({ ...result, title: e.target.value })}
        />
      </Field>
      {number('baseline', 'Baseline')}
      {number('value', 'Current value')}
      {number('goal', 'Target value')}
      <Field className="em-field">
        Unit
        <Input
          value={result.unit ?? ''}
          placeholder="%, ms, hours"
          onChange={(e) => update({ ...result, unit: e.target.value })}
        />
      </Field>
    </>
  )
}

type Props = { item: RecordItem; update: (patch: Partial<RecordItem>) => void; form?: boolean }
export function ObjectiveFields({ item, update, form }: Props) {
  const extras = item.keyResults ?? []
  const { id, baseline, value, goal, unit } = item
  return (
    <>
      <ResultFields
        primary
        result={{ id, title: item.resultTitle ?? '', baseline, value, goal, unit }}
        update={({ title, baseline, value, goal, unit }) =>
          update({ resultTitle: title || undefined, baseline, value, goal, unit })
        }
      />
      {extras.map((result, i) => (
        <div key={result.id} className="em-fields em-wide ok-fields">
          <div className="line em-wide">
            <h2>Key result {i + 2}</h2>
            {form && (
              <Button
                className="end"
                variant="quiet"
                aria-label={'Remove key result ' + (i + 2)}
                onClick={() => update({ keyResults: extras.filter((r) => r.id !== result.id) })}
              >
                <X />
              </Button>
            )}
          </div>
          <ResultFields
            result={result}
            update={(next) => update({ keyResults: extras.map((r) => (r.id === next.id ? next : r)) })}
          />
        </div>
      ))}
      {form && (
        <Button
          className="em-wide"
          variant="pill"
          onClick={() => update({ keyResults: [...extras, blankResult()] })}
        >
          <Plus />
          Add key result
        </Button>
      )}
    </>
  )
}
