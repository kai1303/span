import { useId, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, ExternalLink, Plus } from 'lucide-react'
import {
  Anchor,
  Button,
  Collapse,
  DatePicker,
  Field,
  Input,
  Panel,
  Select,
} from '../../design-system/primitives'
import {
  active,
  candidateSchema,
  matchSkills,
  sources,
  type Candidate,
  type CandidateData,
  type Position,
} from './model'
import { CandidateCv, PdfReader } from './CandidateCv'
import './profile.css'

export const profileLinks = [
  ['linkedin', 'LinkedIn'],
  ['github', 'GitHub'],
  ['cv', 'CV'],
] as const

type Props = {
  row: Candidate
  creating: boolean
  position?: Position
  positions: Position[]
  available: Position[]
  today: string
  open: boolean
  setOpen: (value: boolean) => void
  children: ReactNode
  reviewed: boolean
  cvRequired: boolean
  exampleCv?: string
  editing: boolean
  edit: (value: boolean) => void
  change: (patch: Partial<CandidateData>) => void
  rename: (title: string) => void
}

export function CandidateProfile({
  row,
  creating,
  position,
  positions,
  available,
  today,
  open,
  setOpen,
  children,
  reviewed,
  cvRequired,
  exampleCv,
  editing,
  edit,
  change,
  rename,
}: Props) {
  const id = useId()
  const c = row.candidate
  function addCv() {
    setOpen(true)
    edit(true)
  }
  const skills = matchSkills(c.skills, position?.position.skills ?? '')
  const skillHint = !!skills.total && (
    <small className="em-wide">
      {skills.matched.length} of {skills.total} required skills listed
      {skills.missing.length ? ' · Missing ' + skills.missing.join(', ') : ''}
    </small>
  )
  const links = profileLinks.filter(
    ([key]) => key !== 'cv' && c[key] && candidateSchema.shape[key].safeParse(c[key]).success,
  )
  return (
    <div>
      {!creating && (
        <Panel className="hi-profile-heading">
          <Button
            variant="quiet"
            className="hi-profile-toggle"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            <ChevronRight aria-hidden />
            CV
          </Button>
          {!open && <CandidateCv {...{ row, position, exampleCv }} add={addCv} />}
        </Panel>
      )}
      <div id={id}>
        <Collapse open={open} preserve={!creating}>
          <fieldset className="hi-profile-area" disabled={!open}>
            {!editing &&
              (!c.cv && (c.cvPdf || exampleCv) ? (
                <div className="hi-profile-document">
                  {open && <PdfReader {...{ row, position, exampleCv }} />}
                </div>
              ) : (
                open && <CandidateCv row={row} add={addCv} />
              ))}
            {editing && (
              <div>
                <div className="hi-profile">
                  <div className="em-fields">
                    <Field className="em-field">
                      Candidate name
                      <Input
                        autoComplete="off"
                        required
                        maxLength={500}
                        value={row.title}
                        onChange={(e) => rename(e.target.value)}
                      />
                    </Field>
                    <Field className="em-field">
                      Email
                      <Input
                        type="email"
                        maxLength={4096}
                        value={c.email}
                        onChange={(e) => change({ email: e.target.value })}
                      />
                    </Field>
                    <div className={!creating && c.source === 'CV' ? 'em-field em-wide' : 'em-field'}>
                      Position
                      <Select
                        label="Position"
                        disabled={!active(row)}
                        options={[
                          { value: '', label: 'Talent pool' },
                          ...positions
                            .filter((p) => available.includes(p) || p === position)
                            .map((p) => ({ label: p.title, value: p.id })),
                        ]}
                        value={c.positionId}
                        onChange={(positionId) => {
                          if (positionId !== c.positionId) change({ positionId, screening: undefined })
                        }}
                      />
                    </div>
                    {creating ? (
                      <div className="em-field">
                        Sourced on
                        <DatePicker
                          required
                          label="Sourced on"
                          value={c.trail[0].day}
                          max={today}
                          onChange={(day) => change({ trail: [{ day, stage: 'Sourced' }] })}
                        />
                      </div>
                    ) : (
                      c.source !== 'CV' && (
                        <div className="em-field">
                          Source
                          <Select
                            label="Source"
                            options={sources.map((value) => ({ label: value, value }))}
                            value={c.source}
                            onChange={(source) => change({ source })}
                          />
                        </div>
                      )
                    )}
                    {reviewed && active(row) && (
                      <small className="em-wide">
                        Changing the position clears its CV review when you save.
                      </small>
                    )}
                    <Field className="em-field em-wide">
                      Skills
                      <Input
                        placeholder="Comma-separated skills"
                        maxLength={4096}
                        value={c.skills}
                        onChange={(e) => change({ skills: e.target.value })}
                      />
                    </Field>
                    {skillHint}
                    <ProfileLinkFields row={row} change={change} cvRequired={cvRequired} />
                  </div>
                  {links.length > 0 && (
                    <div className="hi-links">
                      {links.map(([key, label]) => (
                        <Anchor key={key} href={c[key]} target="_blank" rel="noreferrer">
                          Open {label}
                          <ExternalLink />
                        </Anchor>
                      ))}
                    </div>
                  )}
                </div>
                {children}
              </div>
            )}
          </fieldset>
        </Collapse>
      </div>
    </div>
  )
}

function ProfileLinkFields({ row, change, cvRequired }: Pick<Props, 'row' | 'change' | 'cvRequired'>) {
  const c = row.candidate
  const focus = useRef<string | undefined>(undefined)
  const [fields, setFields] = useState(() =>
    profileLinks.flatMap(([key]) => (c[key] || key === 'cv' ? [key] : [])),
  )
  const visible = profileLinks.filter(([key]) => (key === 'cv' ? !c.cvPdf : fields.includes(key) || !!c[key]))
  const missing = profileLinks.filter(([key]) => !fields.includes(key) && !c[key])
  return (
    <>
      {visible.map(([key, label]) => (
        <Field className={key === 'cv' ? 'em-field em-wide' : 'em-field'} key={key}>
          {label} URL{key === 'cv' && cvRequired ? ' (required)' : ''}
          <Input
            type="url"
            required={key === 'cv' && cvRequired}
            maxLength={4096}
            value={c[key]}
            placeholder="https://"
            autoFocus={focus.current === key}
            onChange={(e) => {
              if (!fields.includes(key)) setFields([...fields, key])
              change({ [key]: e.target.value })
            }}
          />
        </Field>
      ))}
      {!!missing.length && (
        <div className="hi-add-links em-wide">
          {missing.map(([key, label]) => (
            <Button
              key={key}
              variant="quiet"
              aria-label={'Add ' + label + ' link'}
              onClick={() => {
                focus.current = key
                setFields([...fields, key])
              }}
            >
              <Plus aria-hidden />
              {label}
            </Button>
          ))}
        </div>
      )}
    </>
  )
}
