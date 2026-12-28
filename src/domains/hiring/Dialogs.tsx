import { editError, type OfferEdit } from './offers'
import { useRef, useState } from 'react'
import { ConfirmDialog } from '../../design-system/ConfirmDialog'
import { DraftDialog } from '../../design-system/DraftDialog'
import {
  Button,
  Input,
  Field,
  Select,
  TextArea,
  DatePicker,
  Switcher,
  Panel,
} from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import {
  active,
  activeRounds,
  current,
  move,
  candidateSchema,
  ratingsSchema,
  type RoundSettings,
  type Candidate,
  type CandidateData,
  type Position,
} from './model'
import { CandidateHistory } from './CandidateHistory'
import { CandidateProfile, profileLinks } from './CandidateProfile'
import { sampleDocument } from './sample'
import { ProfileIntake } from './ProfileIntake'
import { fillProfile } from './intake'
import { CvScreen } from './CvScreen'
import { CvRules } from './CvRules'
import { screeningPlan, type ScreenAgent } from './screening'
import { inRound, nextStage } from './board'
import { completeScorecard } from './interviewReview'
import type { Jump } from './TimelineReview'
import { end } from './queries'

type Actions = {
  save: (r: RecordItem) => Promise<void>
  remove: (r: RecordItem) => Promise<void>
  close: () => void
}
export type Section = 'Profile' | 'Follow-up' | 'Add CV' | 'CV screening' | 'Interviews'
const options = <T extends string>(values: readonly T[]) => values.map((value) => ({ label: value, value }))
function removal(r: RecordItem, remove: Actions['remove']) {
  return r.updated ? { title: r.title, name: r.kind, remove: () => remove(r) } : undefined
}

export function PositionDialog({
  initial,
  close,
  save,
  remove,
  rules,
}: Actions & { initial: Position; rules?: boolean }) {
  const [tab, view] = useState(rules ? 'CV rules' : 'Position')
  const [row, set] = useState(initial)
  const p = row.position
  const change = (patch: Partial<Position['position']>) => set({ ...row, position: { ...p, ...patch } })
  return (
    <DraftDialog
      title={row.updated ? 'Edit position' : 'New position'}
      action={row.updated ? 'Save changes' : 'Create position'}
      dirty={row !== initial}
      onSave={() => {
        if (!row.title.trim() || !(p.seats >= 1 && p.seats <= 10000)) {
          view('Position')
          throw Error('Enter a position title and headcount between 1 and 10,000.')
        }
        if (p.screening && !screeningPlan.safeParse(p.screening).success) {
          view('CV rules')
          throw Error('Use 1–20 rules with unique, nonempty names of up to 160 characters.')
        }
        return save(row)
      }}
      close={close}
      removal={removal(initial, remove)}
      className="hi-form"
    >
      <Switcher
        fit
        label="Position settings"
        options={['Position', 'CV rules']}
        value={tab}
        onChange={view}
      />
      {tab === 'CV rules' ? (
        <CvRules job={row} change={(screening) => change({ screening })} />
      ) : (
        <>
          <Field className="em-field">
            Position title
            <Input
              required
              maxLength={500}
              value={row.title}
              onChange={(e) => set({ ...row, title: e.target.value })}
              placeholder="Senior platform engineer"
            />
          </Field>
          <div className="em-fields">
            <Field className="em-field">
              Headcount
              <Input
                type="number"
                min={1}
                max={10000}
                required
                value={p.seats || ''}
                onChange={(e) => change({ seats: Number(e.target.value) })}
              />
            </Field>
            <div className="em-field">
              Status
              <Select
                label="Status"
                options={options(['Open', 'Paused', 'Closed'] as const)}
                value={p.state}
                onChange={(state) => change({ state })}
              />
            </div>
          </div>
          <Field className="em-field">
            Required skills
            <Input
              maxLength={4096}
              placeholder="Go, Kubernetes, SQL"
              value={p.skills}
              onChange={(e) => change({ skills: e.target.value })}
            />
          </Field>
          <Field className="em-field">
            Job description
            <TextArea rows={5} value={row.body} onChange={(e) => set({ ...row, body: e.target.value })} />
          </Field>
        </>
      )}
    </DraftDialog>
  )
}

type Props = Actions & {
  ask: ScreenAgent
  sample?: string
  initial: Candidate
  creating: boolean
  interview?: number
  section: Section
  positions: Position[]
  available: Position[]
  today: string
  now: Date
}
type Outcome = 'Hired' | 'Offer declined' | 'Rejected'
type Decision = RoundSettings['round'] | 'Offer' | Outcome

export function CandidateDialog({
  creating,
  initial,
  ask,
  sample,
  interview,
  section,
  positions,
  available,
  today,
  now,
  close,
  save,
  remove,
}: Props) {
  const [row, set] = useState(initial)
  const [checking, wait] = useState(false)
  const [collecting, collect] = useState(false)
  const [pending, confirm] = useState<{ form: HTMLFormElement; outcome: Outcome }>()
  const reject = (form: HTMLFormElement) => confirm({ form, outcome: 'Rejected' })
  const hiring = pending?.outcome === 'Hired'
  const declining = pending?.outcome === 'Offer declined'
  const [offerEdit, setOfferEdit] = useState<OfferEdit>()
  const [decisionNote, writeNote] = useState('')
  const intent = useRef<{ stage: Decision; reason: string } | undefined>(undefined)
  const panel = useRef<HTMLDivElement>(null)
  const c = row.candidate
  const stage = current(row).stage
  const position = positions.find((p) => p.id === c.positionId)
  const [profileOpen, setProfileOpen] = useState(creating || section === 'Add CV')
  const [editingProfile, editProfile] = useState(creating || section === 'Add CV')
  const cvRequired = creating || !!initial.candidate.cv
  const exampleCv = sample && !cvRequired && !c.cvPdf ? sampleDocument(initial) : undefined
  const change = (patch: Partial<CandidateData>) =>
    set((old) => ({ ...old, candidate: { ...old.candidate, ...patch } }))
  const firstRound = activeRounds(position)[0].round
  const [jump, goTo] = useState<Jump | undefined>(() => {
    if (section === 'CV screening') return { stage: 'CV screening' }
    if (section !== 'Interviews') return
    const target = interview === undefined ? undefined : c.interviews[interview]
    return {
      stage:
        target?.round ??
        (inRound(stage) ? stage : (c.interviews.find((i) => !i.canceled && !i.review)?.round ?? firstRound)),
    }
  })
  function profile() {
    setProfileOpen(true)
    editProfile(true)
    panel.current?.scrollTo(0, 0)
  }
  const next = nextStage(row, position)
  const destination = inRound(stage) && next && (next === 'Offer' || inRound(next)) ? next : undefined
  const canDecide = ['Sourced', 'CV screening'].includes(stage)
  // Scope the decision to this submission. A failed save must never change what Save changes does.
  function decide(form: HTMLFormElement, target: Decision, note = '') {
    intent.current = { stage: target, reason: note }
    try {
      form.requestSubmit()
    } finally {
      intent.current = undefined
    }
  }
  async function submit() {
    const direct = intent.current
    if (!row.title.trim()) {
      profile()
      throw Error('Enter the candidate’s name.')
    }
    if (c.email && !/^[^\s@]+@[^\s@]+$/.test(c.email)) {
      profile()
      throw Error('Check the email address.')
    }
    if (cvRequired && !c.cvPdf && !c.cv.trim()) {
      profile()
      throw Error('Choose a PDF or add an HTTPS link to the CV.')
    }
    if (profileLinks.some(([key]) => !candidateSchema.shape[key].safeParse(c[key]).success)) {
      profile()
      throw Error('Use HTTPS links for LinkedIn, GitHub and the CV.')
    }
    if (c.outreach.some((o) => !o.day || !o.note.trim())) {
      panel.current?.querySelector('.hi-note-editor')?.scrollIntoView({ block: 'center' })
      throw Error('In Hiring journey, enter a contact date and note, or remove the empty entry.')
    }
    const invalidRatings = c.interviews.find(
      (i) => i.review?.ratings && !ratingsSchema.safeParse(i.review.ratings).success,
    )
    if (invalidRatings) {
      goTo({ stage: invalidRatings.round })
      throw Error(
        'Give each criterion a unique name and a rating from 1 to 5, or remove the incomplete criterion.',
      )
    }
    const invalid = c.interviews.find(
      (i) => !i.interviewer.trim() || (i.review && !completeScorecard(i.review)),
    )
    if (invalid) {
      goTo({ stage: invalid.round })
      throw Error(
        'Enter an interviewer, then choose a score and recommendation for each open scorecard and add feedback.',
      )
    }
    const upcoming = c.interviews.find((i) => !i.canceled && !i.review && end(i) > now.getTime())
    if (direct && ['Rejected', 'Hired', 'Offer declined'].includes(direct.stage) && upcoming) {
      goTo({ stage: upcoming.round })
      throw Error('Cancel upcoming interviews before closing the application.')
    }
    if (direct?.stage === 'Offer' && !position) {
      profile()
      throw Error('Choose a position before making an offer.')
    }
    if (offerEdit && editError(offerEdit)) {
      goTo({ stage: 'Offer' })
      throw Error(editError(offerEdit))
    }
    const updated = direct ? move(row, direct.stage, today, direct.reason) : row
    await save({
      ...updated,
      candidate: {
        ...updated.candidate,
        ...(offerEdit ? { offers: [...(c.offers ?? []), offerEdit] } : {}),
        interviews: c.interviews.map((i) =>
          i.review && !i.review.at ? { ...i, review: { ...i.review, at: now.getTime() } } : i,
        ),
      },
    })
  }
  const followUp = (
    <div className="em-fields hi-follow-up">
      {active(row) && (
        <>
          <Field className="em-field">
            Next action
            <Input
              placeholder="Add a next step"
              maxLength={4096}
              value={c.next}
              onChange={(e) => change({ next: e.target.value })}
            />
          </Field>
          <div className="em-field">
            Follow-up date
            <DatePicker
              label="Follow-up date"
              value={c.followUp}
              onChange={(followUp) => change({ followUp })}
            />
          </div>
        </>
      )}
      <Field className="em-field em-wide">
        Private notes
        <TextArea
          rows={2}
          placeholder="Add a private note"
          value={row.body}
          onChange={(e) => set({ ...row, body: e.target.value })}
        />
      </Field>
    </div>
  )
  return (
    <>
      <DraftDialog
        size="drawer"
        expanded
        title={!creating ? initial.title : 'Add candidate'}
        action={creating ? 'Save candidate' : 'Save changes'}
        onSave={submit}
        disabled={checking || collecting}
        dirty={row !== initial || !!offerEdit}
        close={close}
        className="hi-candidate"
        removal={removal(initial, remove)}
      >
        <div className="hi-form" ref={panel}>
          {(creating ||
            (profileOpen &&
              editingProfile &&
              !initial.candidate.cv &&
              !initial.candidate.cvPdf &&
              !exampleCv)) && (
            <div inert={checking}>
              <ProfileIntake
                creating={creating}
                ask={ask}
                wait={collect}
                row={row}
                attach={(cvPdf) => change({ cvPdf, cv: '', ...(!creating ? {} : { screening: undefined }) })}
                apply={(details) => set((old) => fillProfile(old, details))}
              />
            </div>
          )}
          <div inert={checking}>
            {section === 'Follow-up' && followUp}
            <CandidateProfile
              creating={creating}
              {...{ row, position, positions, available, today, change, cvRequired, exampleCv }}
              open={profileOpen}
              setOpen={setProfileOpen}
              editing={editingProfile}
              edit={editProfile}
              reviewed={!!initial.candidate.screening}
              rename={(title) => set({ ...row, title })}
            >
              {section !== 'Follow-up' && followUp}
            </CandidateProfile>
          </div>
          <div inert={collecting}>
            <CandidateHistory
              originalCount={initial.candidate.interviews.length}
              {...{ row, position, today, now, change, interview, jump }}
              busy={checking}
              offer={{
                edit: offerEdit,
                setEdit: setOfferEdit,
                decide: (form, outcome) => confirm({ form, outcome }),
              }}
              actions={
                destination
                  ? { next: destination, advance: (form) => decide(form, destination), reject }
                  : undefined
              }
            >
              {position ? (
                <CvScreen
                  key={position.id}
                  pdf={c.cvPdf}
                  job={position}
                  report={c.screening}
                  actions={
                    canDecide
                      ? {
                          round: firstRound,
                          advance: (form) => decide(form, firstRound),
                          reject: (form, reason) => decide(form, 'Rejected', reason),
                        }
                      : undefined
                  }
                  change={(screening) => change({ screening })}
                  busy={checking}
                  {...{ today, ask, wait }}
                  sample={exampleCv ?? sample}
                />
              ) : (
                <Panel className="hi-steps">
                  <h2>Choose a position to screen this CV</h2>
                  <small>Start with the skills or job requirements for the role.</small>
                  <Button variant="pill" onClick={profile}>
                    Edit position
                  </Button>
                </Panel>
              )}
            </CandidateHistory>
          </div>
        </div>
      </DraftDialog>
      {pending && (
        <ConfirmDialog
          title={hiring ? 'Accept offer?' : declining ? 'Record declined offer?' : 'Reject candidate?'}
          action={hiring ? 'Hire and add to Team' : declining ? 'Confirm decline' : 'Confirm rejection'}
          disabled={!hiring && !decisionNote.trim()}
          onCancel={() => {
            confirm(undefined)
            writeNote('')
          }}
          onConfirm={() => {
            confirm(undefined)
            decide(pending.form, pending.outcome, hiring ? '' : decisionNote.trim())
            writeNote('')
          }}
        >
          <p>
            {hiring
              ? 'This fills one seat and creates a Team profile and starts onboarding for'
              : 'This saves the review and closes the application for'}{' '}
            {row.title.trim() || 'this candidate'}. This decision is final.
          </p>
          {!hiring && (
            <Field className="em-field">
              Decision reason
              <TextArea
                required
                rows={3}
                maxLength={4096}
                value={decisionNote}
                onChange={(e) => writeNote(e.target.value)}
                placeholder={
                  declining
                    ? 'Why did the candidate decline?'
                    : 'Explain the job-related reason for this decision'
                }
              />
            </Field>
          )}
        </ConfirmDialog>
      )}
    </>
  )
}
