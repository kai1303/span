import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUp, Paperclip, X, PanelRightClose, Square, MousePointer2 } from 'lucide-react'
import { Input, Button, MotionButton, TextArea } from './primitives'
import { useControlMotion } from './motion'
import type { AskAgent } from './corner/agent'
import type { RecordItem } from '../workspace'

export function ProjectAssistant({
  ask,
  hide,
  close,
  apply,
  item,
  visible,
  disabled,
  onDraft,
}: {
  ask?: AskAgent
  hide: () => void
  close: () => void
  apply: (text: string) => void
  item: RecordItem
  visible: boolean
  disabled?: boolean
  onDraft: (dirty: boolean) => void
}) {
  const [text, input] = useState('')
  const [answer, set] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [file, attach] = useState<{ name: string; text: string }>()
  useEffect(() => onDraft(!!(text || file || answer)), [text, file, answer, onDraft])
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | undefined>(undefined)
  const { reveal, interactive } = useControlMotion()
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (visible) area.current?.focus()
  }, [visible])
  async function send() {
    if (!text.trim() || busy) return
    const question = [
      'Draft concise Markdown for a project description. Return only the proposed description.',
      item.title,
      item.summary,
      text,
      file?.text,
    ]
      .filter(Boolean)
      .join('\n')
    if (question.length > 2000) return fail('Shorten the request or attached text to fit 2,000 characters.')
    const controller = new AbortController()
    request.current = controller
    fail('')
    set('')
    wait(true)
    try {
      if (!ask) {
        set(
          '## ' +
            (item.title || 'Project plan') +
            '\n\n' +
            text.trim() +
            '\n\n### Next steps\n\n- [ ] Confirm scope and ownership\n- [ ] Review the pilot with the team\n- [ ] Agree on a release date',
        )
        return
      }
      // Newer agent streams include full response snapshots alongside text deltas.
      let snapshot = ''
      let streamed = ''
      for await (const chunk of ask({
        question,
        signal: controller.signal,
        history: [],
        attached: false,
        onResponse: (response) => {
          snapshot = response.messages
            .filter((m) => m.phase !== 'commentary')
            .map((m) => m.text)
            .join('\n\n')
          if (snapshot) set(snapshot)
        },
      })) {
        streamed += chunk
        if (!snapshot) set(streamed)
      }
      if (!snapshot.trim() && !streamed.trim())
        fail('No description was returned. Try a more specific request.')
    } catch (e) {
      if (!controller.signal.aborted) fail(e instanceof Error ? e.message : 'Unable to draft this project.')
    } finally {
      wait(false)
    }
  }
  return (
    <motion.aside
      {...reveal}
      className="pc-assistant"
      inert={disabled}
      aria-label="Project creation assistant"
      hidden={!visible}
    >
      <div className="line">
        <Button variant="quiet" aria-label="Hide agent" onClick={hide}>
          <PanelRightClose />
          Hide
        </Button>
        <Button variant="quiet" className="end" aria-label="Close project creation" onClick={close}>
          <X />
        </Button>
      </div>
      <div className="pc-answer">
        {answer ? (
          <>
            <div>{answer}</div>
            {!busy && !error && (
              <Button
                variant="pill"
                onClick={() => {
                  apply(answer)
                  hide()
                  set('')
                  input('')
                  attach(undefined)
                }}
              >
                Append to description
              </Button>
            )}
          </>
        ) : (
          <>
            <MousePointer2 />
            <h3>Draft a new project</h3>
            <p>Describe the outcome, scope and delivery timeline.</p>
            {['Outline the scope', 'Research customer requests', 'Plan timeline', 'Choose the team'].map(
              (s) => (
                <Button
                  key={s}
                  variant="pill"
                  onClick={() => {
                    input(s + ' for ' + (item.title || ''))
                    area.current?.focus()
                  }}
                >
                  {s}
                </Button>
              ),
            )}
          </>
        )}
        {busy && <small role="status">Drafting…</small>}
      </div>
      {error && <small role="alert">{error}</small>}
      <small>
        {ask
          ? 'Codex receives your request, title, summary and attached text.'
          : 'Local preview · Sample outline only'}
      </small>
      <div className="pc-message">
        {file && (
          <Button variant="quiet" onClick={() => attach(undefined)}>
            {file.name}
            <X />
          </Button>
        )}
        <TextArea
          ref={area}
          placeholder="Draft your project…"
          aria-label="Message"
          value={text}
          maxLength={1900}
          onChange={(e) => input(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <Input
          hidden
          type="file"
          accept=".txt,.md"
          ref={picker}
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            if (f.size > 6000 || !/[.](txt|md)$/i.test(f.name))
              return fail('Attach a short text or Markdown file.')
            fail('')
            attach({ name: f.name, text: await f.text() })
          }}
        />
        <div className="line">
          <Button variant="quiet" aria-label="Attach text file" onClick={() => picker.current?.click()}>
            <Paperclip />
          </Button>
          <MotionButton
            {...interactive}
            variant="primary"
            className="end"
            disabled={!busy && !text.trim()}
            aria-label={busy ? 'Stop' : 'Send message'}
            onClick={() => (busy ? request.current?.abort() : void send())}
          >
            {busy ? <Square /> : <ArrowUp />}
          </MotionButton>
        </div>
      </div>
    </motion.aside>
  )
}
