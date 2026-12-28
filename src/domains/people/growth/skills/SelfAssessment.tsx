import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import { ArrowLeft, ArrowRight, Check, CircleCheck } from 'lucide-react'
import { SpanBrand } from '../../../../design-system/SpanBrand'
import { Button, Panel, ProgressBar } from '../../../../design-system/primitives'
import { period, updateRating, type Review } from './assessment'
import { skills } from './rubric'
import { RatingEditor } from './RatingEditor'
import '../../../../components.css'
import '../../../../controls/base.css'
import './skills.css'
import './self-assessment.css'

type Invitation = { quarter: string; expires: number }
const token = location.hash.slice(1)
const closed = 'This link is expired, revoked or already used. Ask your manager for a new link.'

async function form(answers?: Review['ratings']) {
  if (!/^[0-9a-f]{64}$/.test(token)) throw Error(closed)
  const response = await fetch('/v1/form', {
    method: answers ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(answers && { 'Content-Type': 'application/json' }) },
    body: JSON.stringify(answers),
    credentials: 'omit',
    redirect: 'error',
  })
  if (response.status === 410) throw Error(closed)
  if (!response.ok) throw Error('Could not reach Span. Please try again.')
  return response.json()
}

function Questionnaire({ invite }: { invite: Invitation }) {
  const [draft, set] = useState<Review>({ quarter: invite.quarter, target: 0, ratings: {} })
  const [index, pick] = useState(0)
  const [pending, wait] = useState(false)
  const [done, finish] = useState(false)
  const [error, report] = useState('')
  const skill = skills[index]
  const rows = skills.map(({ id }) => draft.ratings[id])
  const complete = rows.map((r) => Boolean(r?.self && r.note.trim()))
  const count = complete.filter(Boolean).length
  const invalid = rows.findIndex((r, i) => r && !complete[i])
  const dirty = rows.some(Boolean) && !done
  useEffect(() => {
    if (!dirty) return
    const guard = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])
  async function submit() {
    if (pending || !count || invalid >= 0) return
    wait(true)
    report('')
    try {
      await form(draft.ratings)
      history.replaceState(null, '', '/')
      finish(true)
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (done)
    return (
      <Panel className="pane self-result" role="status">
        <CircleCheck />
        <h1>Assessment submitted</h1>
        <p>Your manager can now compare ratings for {period(invite.quarter)}. You can close this tab.</p>
      </Panel>
    )
  return (
    <>
      <header>
        <h1>
          Self-assessment <span>· {period(invite.quarter)}</span>
        </h1>
        <p>Choose the level that best describes your work. You can leave a skill unrated.</p>
      </header>
      <div className="self-layout">
        <nav aria-label="Skills" inert={pending}>
          <div className="line">
            <strong>Your progress</strong>
            <small className="end">
              {count} of {skills.length} rated
            </small>
          </div>
          <ProgressBar label="Skills rated" value={(100 * count) / skills.length} />
          <div className="self-steps">
            {skills.map(({ id, name }, i) => (
              <Button key={id} variant="quiet" aria-pressed={index === i} onClick={() => pick(i)}>
                {complete[i] ? <Check /> : <span>{i + 1}</span>}
                {name}
              </Button>
            ))}
          </div>
        </nav>
        <Panel className="pane self-content">
          {skill ? (
            <>
              <div aria-live="polite">
                <small>
                  Skill {index + 1} of {skills.length}
                </small>
                <h2>{skill.name}</h2>
              </div>
              <div className="skill-editor">
                <RatingEditor
                  key={skill.id}
                  perspective="self"
                  skill={skill}
                  target={rows[index]?.self ?? 0}
                  row={rows[index]}
                  sources={[]}
                  change={(patch) => set(updateRating(draft, skill.id, patch))}
                />
              </div>
            </>
          ) : (
            <>
              <h2>Review your responses</h2>
              <p>Only rated skills and their examples will be shared. You can submit once.</p>
              {skills.map(({ name, id }, i) => (
                <div key={id} className="self-summary">
                  <div className="line">
                    <strong>{name}</strong>
                    <Button className="end" variant="quiet" disabled={pending} onClick={() => pick(i)}>
                      {rows[i]?.self ?? 'Unrated'} · Edit
                    </Button>
                  </div>
                  <p>{rows[i]?.note}</p>
                </div>
              ))}
              {invalid >= 0 && (
                <p role="alert">Add a score and example for {skills[invalid].name} or clear the entry.</p>
              )}
              {!count && invalid < 0 && <p role="alert">Rate at least one skill to submit.</p>}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <footer className="line">
            <Button variant="quiet" disabled={!index || pending} onClick={() => pick(index - 1)}>
              <ArrowLeft /> Back
            </Button>
            {skill ? (
              <Button className="end" variant="primary" onClick={() => pick(index + 1)}>
                {index === skills.length - 1 ? 'Review answers' : 'Next skill'} <ArrowRight />
              </Button>
            ) : (
              <Button
                variant="primary"
                className="end"
                onClick={submit}
                disabled={pending || !count || invalid >= 0}
              >
                {pending ? 'Submitting…' : 'Submit assessment'}
              </Button>
            )}
          </footer>
        </Panel>
      </div>
      <small>
        Link expires {new Date(invite.expires * 1000).toLocaleString()}. Keep this tab open until you submit.
      </small>
    </>
  )
}
function App() {
  const [invite, open] = useState<Invitation>()
  const [message, show] = useState('Opening assessment…')
  useEffect(() => {
    form()
      .then(open)
      .catch((e) => show(e.message))
  }, [])
  return (
    <main className="self-page">
      <div className="line self-brand">
        <SpanBrand />
        <span aria-hidden="true">Span</span>
      </div>
      {invite ? (
        <Questionnaire invite={invite} />
      ) : (
        <Panel className="pane self-result" role="status">
          {message}
        </Panel>
      )}
    </main>
  )
}
window.addEventListener('hashchange', () => location.reload())
createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
)
