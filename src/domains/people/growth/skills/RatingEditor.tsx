import { Field, Select, Switcher, TextArea } from '../../../../design-system/primitives'
import type { Rating } from './assessment'
import { levels, type skills } from './rubric'

type Props = {
  perspective?: 'self' | 'manager'
  skill: (typeof skills)[number]
  row?: Rating
  target: number
  sources: { value: string; label: string }[]
  change: (patch: Partial<Rating>) => void
}

export function RatingEditor({ skill, row, target, sources, change, perspective }: Props) {
  const scored = perspective === 'manager' ? row?.manager : row?.self || row?.manager
  return (
    <>
      <div className="skill-scale">
        {skill.expectations.map((text, i) => (
          <div key={i} data-target={target === i + 1}>
            <strong>
              {i + 1} · {levels[i]}
            </strong>
            <span>{text}</span>
          </div>
        ))}
      </div>
      {(['self', 'manager'] as const)
        .filter((key) => !perspective || key === perspective)
        .map((key) => {
          const name = key === 'self' ? 'Self-assessment' : 'Manager rating'
          return (
            <div className="skill-score" key={key}>
              <span>{name}</span>
              <Switcher
                label={name}
                options={[0, 1, 2, 3, 4, 5]}
                value={row?.[key] ?? 0}
                optionLabel={(n) => (n ? String(n) : '—')}
                optionAriaLabel={(n) => (n ? n + ' · ' + levels[n - 1] : 'Unrated')}
                onChange={(n) => change({ [key]: n || undefined })}
              />
            </div>
          )
        })}
      <Field className="em-field">
        Supporting evidence
        <TextArea
          rows={2}
          required={!!scored}
          maxLength={2000}
          value={row?.note ?? ''}
          placeholder={
            perspective === 'self'
              ? 'What did you do, and what changed as a result?'
              : 'What did they do, and what changed as a result?'
          }
          onChange={(e) => change({ note: e.target.value })}
        />
      </Field>
      {!!sources.length && (
        <Select<string>
          label="Link evidence"
          value={row?.record ?? ''}
          options={[{ value: '', label: 'Link a record (optional)' }, ...sources]}
          onChange={(id) => change({ record: id || undefined })}
        />
      )}
    </>
  )
}
