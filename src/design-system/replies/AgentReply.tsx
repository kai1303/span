import type { AgentResponse } from './response'
import { Component, type ReactNode, lazy, Suspense, useId, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight'
import { Button, Collapse } from '../primitives'
import { useControlMotion } from '../motion'
import { CopyButton } from './CodeBlock'
import '@fontsource/lato/400.css'
import '@fontsource/lato/700.css'
import './reply.css'

const Response = lazy(() => import('./AgentResponse').then((m) => ({ default: m.AgentResponse })))
const states = {
  working: 'Working…',
  thinking: 'Thinking…',
  responding: 'Responding…',
  using_tools: 'Using tools…',
}
type Reply = {
  context?: { id: string; title: string }
  reply?: string
  response?: AgentResponse
  activity?: AgentResponse['activity']
  error?: string
  pending?: boolean
  elapsedMs?: number
  firstTokenMs?: number
}
// Keep partial text and the copy action usable even if a lazy renderer fails.
class ReplyBoundary extends Component<{ text: string; children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <p className="cp-local">{this.props.text}</p> : this.props.children
  }
}

function workedLabel(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return (
    'Worked for ' +
    (ms < 1000
      ? '<1s'
      : seconds < 60
        ? seconds + 's'
        : Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's')
  )
}

function Activity({ message, response }: { message: Reply; response: AgentResponse }) {
  const { pending, reply, elapsedMs } = message
  const { reduced } = useControlMotion()
  const [open, toggle] = useState(false)
  const id = useId()
  if (pending) {
    if (response.tools.length || response.messages.length) return null
    return (
      <div role="status" className="ar-working" data-running>
        {response.step ?? states[response.activity ?? message.activity ?? (reply ? 'responding' : 'working')]}
      </div>
    )
  }
  if (elapsedMs == null) return null
  const hasSteps = response.tools.length > 0 || response.messages.some((m) => m.phase === 'commentary')
  return (
    <div className="ar-activity">
      <Button
        variant="quiet"
        aria-expanded={open}
        aria-label="Agent activity"
        aria-describedby={id + '-label'}
        aria-controls={id}
        onClick={() => toggle(!open)}
      >
        <motion.span
          className="ar-caret"
          animate={{ rotate: open ? 90 : 0 }}
          transition={{ duration: reduced ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
        >
          <CaretRight size={13} aria-hidden />
        </motion.span>
        <span id={id + '-label'}>
          {workedLabel(elapsedMs)}
          {open ? ' · Hide activity' : ' · View activity'}
        </span>
      </Button>
      <div id={id}>
        <Collapse open={open} preserve duration={0.18}>
          {hasSteps ? (
            <ReplyBoundary text="Activity unavailable">
              <Suspense fallback={<div role="status">Loading activity…</div>}>
                <Response response={response} section="activity" />
              </Suspense>
            </ReplyBoundary>
          ) : (
            <p>No activity recorded.</p>
          )}
        </Collapse>
      </div>
    </div>
  )
}
export function AgentReply({
  message,
  suggest,
  actions,
}: {
  message: Reply
  suggest?: (text: string) => void
  actions?: ReactNode
}) {
  const { reply, pending, elapsedMs } = message
  const arrival = useRef(pending)
  const next = message.response?.metadata?.next_input
  const response: AgentResponse = message.response ?? {
    messages: reply ? [{ id: 'reply', text: reply, status: pending ? 'streaming' : 'complete' }] : [],
    components: [],
    tools: [],
  }
  const copy =
    reply || response.messages.map((m) => m.text).join('\n\n') || JSON.stringify(response.components, null, 2)
  if (!pending && elapsedMs == null && !message.response)
    return reply ? <p className="cp-local">{reply}</p> : null
  return (
    <div className="ar-reply">
      <Activity message={message} response={response} />
      {(reply || message.response) && (
        <div aria-busy={!!pending}>
          <ReplyBoundary text={copy}>
            <Suspense fallback={<div role="status">Rendering…</div>}>
              <Response
                response={response}
                section={pending ? 'live' : 'answer'}
                fallback={reply}
                streaming={pending}
                newArrival={arrival.current && !message.error}
                key={message.error ? 'interrupted' : 'reply'}
              />
            </Suspense>
          </ReplyBoundary>
          {!pending && next && suggest && (
            <Button variant="quiet" className="ar-next" onClick={() => suggest(next)}>
              {next}
            </Button>
          )}
          {!pending && (
            <div className="ar-tools" data-actions={!!actions || undefined}>
              <CopyButton label="Copy response" text={copy} />
              {actions}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
