import { useState } from 'react'
import { moveDay } from '../../../design-system/dates'
import { Button, DatePicker, Field, Modal, Switcher, TextArea } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { active } from '../../delivery/policy'
import { NextStep } from './Fields'
import { reviewed, type Responsibility, type Review } from './model'

type Props = { row: Responsibility; today: string; save: (r: RecordItem) => Promise<void>; close: () => void }
export function ReviewDialog({ row, today, save, close }: Props) {
  const { item, person } = row
  const open = active(item)
  const [review, set] = useState<Review>({
    outcome: open ? 'Follow up' : 'Reopen',
    target: item.target > today ? item.target : moveDay(today, 7),
    note: '',
    nextStep: item.nextStep,
  })
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  async function submit() {
    if (busy) return
    wait(true)
    try {
      await save(reviewed(item, review, today, Date.now(), person?.title ?? 'Me'))
      close()
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  return (
    <Modal
      title={open ? 'Review responsibility' : 'Reopen responsibility'}
      onClose={close}
      busy={busy}
      footer={
        <>
          <Button variant="quiet" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="dg-review" disabled={busy}>
            {busy ? 'Saving…' : 'Save review'}
          </Button>
        </>
      }
    >
      <form
        id="dg-review"
        className="dg-review"
        inert={busy}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div>
          <strong>{item.title}</strong>
          <small>
            {person?.title ?? 'Me'} · {item.execution} · {item.autonomy}
          </small>
        </div>
        {open && (
          <Switcher
            label="Review outcome"
            options={['Follow up', 'Complete'] as const}
            value={review.outcome === 'Complete' ? 'Complete' : 'Follow up'}
            onChange={(outcome) => set({ ...review, outcome })}
          />
        )}
        {review.outcome !== 'Complete' && (
          <div className="em-fields">
            <div className="em-field">
              Next review
              <DatePicker
                required
                label="Next review"
                min={moveDay(today, 1)}
                value={review.target}
                onChange={(target) => set({ ...review, target })}
              />
            </div>
            <NextStep
              item={{ ...item, nextStep: review.nextStep }}
              update={({ nextStep }) => set({ ...review, nextStep })}
            />
          </div>
        )}
        <Field className="em-field">
          Review notes
          <TextArea
            rows={4}
            maxLength={9000}
            placeholder="What changed? What support is needed?"
            value={review.note}
            onChange={(e) => set({ ...review, note: e.target.value })}
          />
        </Field>
        <small>
          {review.outcome === 'Complete'
            ? 'This closes the responsibility and clears its reminder. Linked work stays unchanged.'
            : 'This review will appear in the responsibility’s activity.'}
        </small>
        {error && <div role="alert">{error}</div>}
      </form>
    </Modal>
  )
}
