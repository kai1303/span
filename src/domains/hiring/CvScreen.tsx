import { useEffect, useRef, useState } from 'react'
import { Upload, Sparkles } from 'lucide-react'
import { Button, Field, Input, Notice, Panel, TextArea, Switcher } from '../../design-system/primitives'
import { AgentPicker } from '../workspace/AgentPicker'
import { defaultAgent, agentNames } from '../workspace/agents'
import type { Position, CvPdf } from './model'
import { pdfBytes } from './cvDocument'
import {
  agentScreen,
  localScreen,
  requirements,
  screenRequest,
  mergeReview,
  rulesFor,
  type Screening,
  type ScreenAgent,
} from './screening'
import type { ScreeningActions } from './ScreeningSummary'
import { CvFindings } from './CvFindings'
import { readCv } from './readCv'
import './screening.css'

type Props = {
  pdf?: CvPdf
  job: Position
  today: string
  ask: ScreenAgent
  sample?: string
  actions?: ScreeningActions
  report?: Screening
  change: (review?: Screening) => void
  busy: boolean
  wait: (busy: boolean) => void
}
export function CvScreen({ pdf, job, today, ask, sample, report, change, busy, wait, actions }: Props) {
  const [cv, text] = useState('')
  const { method, rules } = rulesFor(job)
  const automatic = method !== 'manual' && job.position.state === 'Open'
  const [criteria, edit] = useState(job.position.skills)
  const [description, describe] = useState(job.body)
  const [mode, choose] = useState(automatic ? 'AI review' : 'Local')
  const [agent, pick] = useState(method === 'manual' ? defaultAgent : method)
  const [editing, show] = useState(!report)
  const [error, fail] = useState('')
  const [reading, read] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  function stop() {
    pending.current?.abort()
    pending.current = null
    wait(false)
    read(false)
  }
  async function load(file: File) {
    if (busy) return
    const task = new AbortController()
    pending.current = task
    wait(true)
    read(true)
    fail('')
    try {
      const result = await readCv(file)
      if (!task.signal.aborted) {
        text(result)
        if (automatic) {
          read(false)
          await run(result, task)
        }
      }
    } catch (e) {
      if (!task.signal.aborted) fail((e as Error).message)
    } finally {
      if (!task.signal.aborted) stop()
    }
  }
  function receive(value: string) {
    if (busy) return
    text(value)
    fail('')
    if (automatic && value.trim()) void run(value)
  }
  async function run(value: string, task = new AbortController()) {
    fail('')
    pending.current = task
    try {
      const plan = job.position.screening
      const terms = plan ? rules.map((r) => r.label) : requirements(criteria)
      if (mode === 'Local') {
        change(mergeReview(localScreen(value, terms, job, today), report))
      } else {
        const request = screenRequest(value, terms, description, plan?.rules)
        wait(true)
        const reply = await ask(request, agent, task.signal)
        if (task.signal.aborted) return
        change(mergeReview(agentScreen(reply, request.context, job, today, agent), report))
      }
      show(false)
    } catch (e) {
      if (!task.signal.aborted) fail((e as Error).message)
    } finally {
      if (!task.signal.aborted) stop()
    }
  }
  return (
    <Panel className="hi-cv" aria-label="CV screening">
      {editing ? (
        <>
          {automatic ? (
            <Notice>
              Adding a file or pasting a CV automatically sends its text, the rules and job description to{' '}
              {agentNames[agent]} and its provider. Remove private details beforehand.
            </Notice>
          ) : (
            <div className="line hi-tools">
              <Switcher
                fit
                label="Screening method"
                disabled={busy}
                options={['Local', 'AI review']}
                value={mode}
                onChange={(s) => {
                  choose(s)
                  fail('')
                }}
              />
              {mode === 'AI review' && (
                <AgentPicker label="Screening agent" value={agent} choose={pick} disabled={busy} />
              )}
            </div>
          )}
          {job.position.screening ? (
            <Panel className="hi-steps">
              <small>
                {rules.length} position rules · {rules.map((r) => r.label).join(' · ')}
              </small>
            </Panel>
          ) : (
            <Field className="em-field">
              Job requirements
              <TextArea
                disabled={busy}
                rows={2}
                value={criteria}
                onChange={(e) => edit(e.target.value)}
                placeholder="Separate requirements with commas or new lines"
              />
            </Field>
          )}
          {mode === 'AI review' && (
            <Field className="em-field">
              Job description for this review
              <TextArea
                disabled={busy || automatic}
                rows={2}
                value={description}
                onChange={(e) => describe(e.target.value)}
              />
            </Field>
          )}
          <div className="line hi-tools">
            <Input
              type="file"
              hidden
              ref={file}
              aria-label="Choose CV file"
              accept=".pdf,.docx,.txt"
              onChange={(e) => {
                const chosen = e.target.files?.[0]
                e.target.value = ''
                if (chosen) void load(chosen)
              }}
            />
            <Button variant="pill" disabled={busy} onClick={() => file.current?.click()}>
              <Upload />
              Choose CV
            </Button>
            <small>PDF, DOCX or TXT · 8 MB</small>
            {pdf && (
              <Button
                variant="pill"
                disabled={busy}
                onClick={() => void load(new File([pdfBytes(pdf)], pdf.name, { type: 'application/pdf' }))}
              >
                Use attached CV
              </Button>
            )}
            {!pdf && sample && (
              <Button
                variant="quiet"
                className="end"
                disabled={busy}
                onClick={() => {
                  receive(sample)
                }}
              >
                Use sample CV
              </Button>
            )}
          </div>
          <Field className="em-field">
            CV text
            <TextArea
              disabled={busy}
              value={cv}
              maxLength={80000}
              rows={5}
              onPaste={(e) => {
                if (!automatic) return
                e.preventDefault()
                const pasted = e.clipboardData.getData('text/plain')
                if (pasted.length > 80000) {
                  fail('Paste at most 80,000 characters.')
                  return
                }
                receive(pasted)
              }}
              onChange={(e) => text(e.target.value)}
              placeholder="Paste the CV here or choose a file above."
            />
          </Field>
          {automatic ? null : mode === 'Local' ? (
            <small>
              Checks terms and common aliases on this device. Only the findings below will be kept when you
              save the candidate.
            </small>
          ) : (
            <Notice>
              Sending shares the CV text, requirements and job description shown here with {agentNames[agent]}{' '}
              and its provider. Remove personal details first. No other candidate fields are included.
            </Notice>
          )}
          {error && <Notice role="alert">{error}</Notice>}
          <div className="line hi-tools">
            {report && !busy && (
              <Button
                variant="quiet"
                onClick={() => {
                  fail('')
                  show(false)
                }}
              >
                Back to findings
              </Button>
            )}
            {busy ? (
              <>
                <span role="status">{reading ? 'Reading CV locally…' : 'Checking evidence…'}</span>
                <Button variant="pill" onClick={stop}>
                  Stop
                </Button>
              </>
            ) : (
              <Button
                className="end"
                variant="primary"
                disabled={!cv.trim() || (!job.position.screening && !criteria.trim())}
                onClick={() => run(cv)}
              >
                <Sparkles />
                {mode === 'Local' ? 'Check CV locally' : 'Send to ' + agentNames[agent]}
              </Button>
            )}
          </div>
        </>
      ) : (
        report && (
          <CvFindings
            {...{ report, job, change, actions }}
            again={() => {
              fail('')
              show(true)
            }}
            remove={() => {
              change(undefined)
              show(true)
            }}
          />
        )
      )}
    </Panel>
  )
}
