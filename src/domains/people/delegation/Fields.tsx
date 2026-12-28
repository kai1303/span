import { DatePicker, Initials, Select } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import type { FieldProps } from '../../contracts'
import { candidates, people } from '../../delivery/capacity/model'
import { active } from '../../delivery/policy'
import { executions, levels, nextSteps } from './model'

export function NextStep({ item, update }: Pick<FieldProps, 'item' | 'update'>) {
  return (
    <div className="em-field">
      Next step
      <Select
        label="Next step"
        value={item.nextStep ?? ''}
        options={[
          { value: '' as const, label: 'None' },
          ...nextSteps(item.owner).map((value) => ({ value, label: value })),
        ]}
        onChange={(value) => update({ nextStep: value || undefined })}
      />
    </div>
  )
}

export function DelegationFields({ item, items, update }: FieldProps) {
  const team = people(items)
  const previous = items.find((t) => t.kind === 'person' && t.id === item.owner && !active(t))
  const tasks = candidates(items)
  const linked = items.find((t) => t.id === item.sourceId)
  if (linked && !tasks.some((t) => t.id === linked.id)) tasks.unshift(linked)
  function assign(owner: string) {
    const autonomy: RecordItem['autonomy'] = !owner
      ? 'Retained'
      : item.owner
        ? item.autonomy
        : 'Review required'
    update({ owner: owner || undefined, autonomy, nextStep: undefined })
  }
  return (
    <>
      <div className="em-field">
        Accountable
        <Select
          label="Accountable"
          value={item.owner ?? ''}
          options={[
            { value: '', label: 'Me' },
            ...[...team, ...(previous ? [previous] : [])].map((p) => ({
              value: p.id,
              label: p.title,
              icon: <Initials name={p.title} />,
            })),
          ]}
          onChange={assign}
        />
      </div>
      <div className="em-field">
        Execution
        <Select
          label="Execution"
          value={item.execution!}
          options={executions.map((value) => ({ value, label: value }))}
          onChange={(execution) => update({ execution })}
        />
      </div>
      <div className="em-field">
        Autonomy
        <Select
          label="Autonomy"
          disabled={!item.owner}
          value={item.autonomy!}
          options={(item.owner ? levels : (['Retained'] as const)).map((value) => ({ value, label: value }))}
          onChange={(autonomy) => update({ autonomy })}
        />
      </div>
      <div className="em-field">
        Next review
        <DatePicker label="Next review" value={item.target} onChange={(target) => update({ target })} />
      </div>
      <NextStep item={item} update={update} />
      <div className="em-field">
        Linked work
        <Select
          label="Linked work"
          value={item.sourceId ?? ''}
          options={[
            { value: '', label: 'No linked work' },
            ...tasks.map((r) => ({ value: r.id, label: r.title })),
          ]}
          onChange={(id) => update({ sourceId: id || undefined })}
        />
      </div>
    </>
  )
}
