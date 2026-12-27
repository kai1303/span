import { useState } from 'react'
import { Field, Input, Select, TextArea } from '../../../design-system/primitives'
import type { FieldProps } from '../../contracts'
import { growthType } from '../domain'
import { meetingBody } from '../meetingNotes'
import { goalState, milestones } from './goals'
import { careerFields, documentBody, evidenceLabel, evidenceLine, reviewFields, sections } from './notes'
import { evidenceFor } from './queries'

function GoalFields({ item, update }: FieldProps) {
  const { topics, notes } = goalState(item)
  const [lines, setLines] = useState(() => topics.map((t) => t.title).join('\n'))
  function change(value: string) {
    setLines(value)
    const list = milestones(value, topics)
    update({ body: meetingBody(list, notes, 'Milestones'), value: list.length ? undefined : item.value })
  }
  return (
    <div className="em-fields gp-fields">
      <Field className="em-field em-wide">
        Milestones
        <TextArea
          rows={3}
          value={lines}
          onChange={(e) => change(e.target.value)}
          placeholder="One milestone per line"
        />
      </Field>
      {topics.length ? (
        <small className="em-wide">Progress follows checked milestones on the Overview tab.</small>
      ) : (
        <Field className="em-field">
          Progress (%)
          <Input
            type="number"
            min={0}
            max={100}
            value={item.value ?? ''}
            placeholder="Unreported"
            onChange={(e) => update({ value: e.target.value ? e.target.valueAsNumber : undefined })}
          />
        </Field>
      )}
      <Field className="em-field em-wide">
        Notes
        <TextArea
          rows={3}
          value={notes}
          onChange={(e) => update({ body: meetingBody(topics, e.target.value, 'Milestones') })}
        />
      </Field>
    </div>
  )
}

export function GrowthBody(props: FieldProps) {
  const { item, items, update } = props
  const career = item.kind === 'person'
  if (!career && growthType(item) === 'Growth goal') return <GoalFields {...props} />
  const headings = career ? careerFields : reviewFields
  const { notes, fields } = sections(item.body, headings)
  const sources = career ? [] : evidenceFor(items, item)
  const change = (field: string, text: string) =>
    update({ body: documentBody(notes, { ...fields, [field]: text }, headings) })
  return (
    <div className="em-fields gp-fields">
      {headings.map((field) => (
        <div
          key={field}
          className={'em-field ' + (career || field === 'Supporting evidence' ? 'em-wide' : '')}
        >
          <Field className="em-field">
            {field}
            {career ? (
              <Input value={fields[field] ?? ''} onChange={(e) => change(field, e.target.value)} />
            ) : (
              <TextArea
                rows={3}
                value={fields[field] ?? ''}
                onChange={(e) => change(field, e.target.value)}
              />
            )}
          </Field>
          {field === 'Supporting evidence' && !!sources.length && (
            <Select<string>
              label="Add evidence"
              value=""
              options={[
                { value: '', label: 'Link a record', disabled: true },
                ...sources.map((s) => ({
                  value: s.id,
                  label: evidenceLabel(s),
                  disabled: fields[field]?.includes('/' + encodeURIComponent(s.id) + ')'),
                })),
              ]}
              onChange={(id) => {
                const source = sources.find((s) => s.id === id)
                if (source) change(field, [fields[field], evidenceLine(source)].filter(Boolean).join('\n'))
              }}
            />
          )}
        </div>
      ))}
      <Field className="em-field em-wide">
        Notes
        <TextArea
          rows={3}
          value={notes}
          onChange={(e) => update({ body: documentBody(e.target.value, fields, headings) })}
        />
      </Field>
    </div>
  )
}
