import { useEffect, useId, useRef, useState } from 'react'
import { ChevronRight, Sparkles, Upload } from 'lucide-react'
import { Button, Collapse, Field, Input, Notice, TextArea } from '../../design-system/primitives'
import { AgentPicker } from '../workspace/AgentPicker'
import { defaultAgent, agentNames } from '../workspace/agents'
import { intakeRequest, readProfile } from './intake'
import { readCv } from './readCv'
import { readDocument } from './cvDocument'
import { CandidateCv } from './CandidateCv'
import type { Candidate, CvPdf } from './model'
import type { ScreenAgent } from './screening'

type Props = {
  ask: ScreenAgent
  row: Candidate
  creating: boolean
  attach: (pdf: CvPdf | undefined) => void
  apply: (details: ReturnType<typeof readProfile>) => void
  wait: (pending: boolean) => void
}

export function ProfileIntake({ ask, apply, wait, row, creating, attach }: Props) {
  const pdf = row.candidate.cvPdf
  const [open, expand] = useState(true)
  const [agent, pick] = useState(defaultAgent)
  const [text, setText] = useState('')
  const [status, message] = useState('')
  const [error, fail] = useState('')
  const [busy, working] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const id = useId()
  useEffect(() => () => pending.current?.abort(), [])

  function stop() {
    pending.current?.abort()
    pending.current = null
    working('')
    wait(false)
  }
  async function run(upload?: File) {
    if (pending.current) return
    const task = new AbortController()
    pending.current = task
    fail('')
    message('')
    working(upload ? 'Reading locally…' : 'Collecting details…')
    wait(true)
    try {
      if (upload) {
        if (/\.pdf$/i.test(upload.name)) {
          const { pdf, text } = await readDocument(upload)
          if (task.signal.aborted) return
          attach(pdf)
          setText(text)
        } else {
          const value = await readCv(upload)
          if (task.signal.aborted) return
          setText(value)
        }
      } else {
        const request = intakeRequest(text)
        const reply = await ask(request, agent, task.signal)
        if (task.signal.aborted) return
        apply(readProfile(reply, request.context.cv))
        expand(false)
        message('Review the suggested details before saving.')
      }
    } catch (e) {
      if (!task.signal.aborted) fail((e as Error).message)
    } finally {
      if (!task.signal.aborted) stop()
    }
  }

  return (
    <div className="hi-intake">
      <div className="line hi-tools">
        <Button
          variant="quiet"
          aria-controls={id}
          aria-expanded={open}
          disabled={!!busy}
          onClick={() => expand(!open)}
        >
          <Sparkles aria-hidden /> Fill from CV <ChevronRight className="hi-chevron" aria-hidden />
        </Button>
        {pdf && creating && <CandidateCv row={row} />}
        {status && <small role="status">{status}</small>}
      </div>
      <div id={id}>
        <Collapse open={open}>
          <div className="hi-steps">
            <div className="line hi-tools">
              <Input
                type="file"
                hidden
                ref={file}
                aria-label="Choose profile CV file"
                accept={pdf ? '.pdf' : '.pdf,.docx,.txt'}
                onChange={(e) => {
                  const upload = e.target.files?.[0]
                  e.target.value = ''
                  if (upload) void run(upload)
                }}
              />
              <Button variant="pill" disabled={!!busy} onClick={() => file.current?.click()}>
                <Upload /> {pdf ? 'Replace PDF' : 'Choose CV'}
              </Button>
              {pdf ? (
                <>
                  <small className="clip">{pdf.name}</small>
                  <Button
                    variant="quiet"
                    disabled={!!busy}
                    onClick={() => {
                      attach(undefined)
                      setText('')
                      message('')
                    }}
                  >
                    Remove PDF
                  </Button>
                </>
              ) : (
                <small>PDF up to 5 MB · DOCX or TXT up to 8 MB</small>
              )}
            </div>
            <Field className="em-field">
              CV for profile
              <TextArea
                rows={4}
                value={text}
                placeholder="Paste the CV or check the text from your file."
                disabled={!!busy}
                onChange={(e) => {
                  setText(e.target.value)
                  fail('')
                }}
              />
            </Field>
            <small>
              Only the text above goes to {agentNames[agent]} and its provider. Suggestions fill empty fields.{' '}
              {pdf
                ? 'The original PDF will be saved with this candidate.'
                : 'Choose a PDF to save it with the candidate, or enter a CV link below.'}
            </small>
            {error && <Notice role="alert">{error}</Notice>}
            <div className="line hi-tools">
              <AgentPicker label="Profile agent" value={agent} choose={pick} disabled={!!busy} />
              {busy ? (
                <>
                  <span role="status">{busy}</span>
                  <Button variant="pill" onClick={stop}>
                    Stop
                  </Button>
                </>
              ) : (
                <Button variant="primary" className="end" disabled={!text.trim()} onClick={() => run()}>
                  Send to {agentNames[agent]}
                </Button>
              )}
            </div>
          </div>
        </Collapse>
      </div>
    </div>
  )
}
