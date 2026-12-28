import { useState } from 'react'
import { RoundList } from './RoundList'
import { Select } from '../../design-system/primitives'
import { activeRounds, positionSchema, type RoundSettings, type Position } from './model'
import { DraftDialog } from '../../design-system/DraftDialog'
import { rulesFor } from './screening'
import { CvRules } from './CvRules'

export type Setting = 'CV screening' | 'Interviews' | RoundSettings['round']
type Props = {
  positions: Position[]
  initial: Position
  stage: Setting
  save: (p: Position) => Promise<void>
  close: () => void
}
export function PipelineSettings({ positions, initial, stage, save, close }: Props) {
  const [base, choose] = useState(initial)
  const [draft, edit] = useState<Position>()
  const job = draft ?? base
  const screening = stage === 'CV screening'
  const update = (patch: Partial<Position['position']>) =>
    edit({ ...job, position: { ...job.position, ...patch } })
  const picker =
    positions.length > 1 ? (
      <Select
        label="Settings position"
        value={job.id}
        disabled={!!draft}
        options={positions.map((p) => ({ value: p.id, label: p.title }))}
        onChange={(id) => choose(positions.find((p) => p.id === id)!)}
      />
    ) : (
      <h3>{job.title}</h3>
    )
  return (
    <DraftDialog
      size="drawer"
      className="hi-form hi-stage-settings"
      title={
        screening
          ? 'CV screening rules · ' + rulesFor(job).rules.length
          : 'Interview rounds · ' + activeRounds(job).length
      }
      action={screening ? 'Save rules' : 'Save rounds'}
      close={close}
      disabled={!draft}
      dirty={!!draft}
      onSave={() => {
        if (!positionSchema.safeParse(job.position).success)
          throw Error(
            screening
              ? 'Enter 1–20 unique, nonempty rule names of up to 160 characters.'
              : 'Choose a whole number of minutes from 1 to 480.',
          )
        return save(job)
      }}
    >
      {screening ? (
        <CvRules
          key={job.id}
          job={job}
          positionPicker={picker}
          change={(screening) => update({ screening })}
        />
      ) : (
        <>
          <div className="line hi-tools">{picker}</div>
          <RoundList
            key={job.id}
            job={job}
            initial={stage === 'Interviews' ? undefined : stage}
            change={(rounds) => update({ rounds })}
          />
          <small>
            Changes apply to new interviews. Existing bookings and candidate history stay in place.
          </small>
        </>
      )}
    </DraftDialog>
  )
}
