import type { AgentResponse } from './response'
import { Component, type ReactNode, lazy, Suspense, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { Button } from '../primitives'
import { useControlMotion } from '../motion'
import { CopyButton } from './CodeBlock'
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

function duration(ms: number) {
  return ms < 1000 ? Math.round(ms) + 'ms' : Number((ms / 1000).toFixed(1)) + 's'
}
function Activity({ message }: { message: Reply }) {
  const { pending, reply, context, elapsedMs, firstTokenMs, error } = message
  const { reduced, transition } = useControlMotion()
  const [open, toggle] = useState(false)
  if (pending)
    return (
      <motion.div
        role="status"
        className="ar-working"
        animate={reduced ? { opacity: 1 } : { opacity: [0.65, 1, 0.65] }}
        transition={reduced ? transition : { repeat: Infinity, duration: 1.6 }}
      >
        {message.response?.step ??
          states[message.response?.activity ?? message.activity ?? (reply ? 'responding' : 'working')]}
      </motion.div>
    )
  if (elapsedMs == null) return null
  return (
    <div className="ar-activity">
      <Button variant="quiet" aria-expanded={open} aria-label="Agent activity" onClick={() => toggle(!open)}>
        Worked for {duration(elapsedMs)} · {open ? 'Hide' : 'View'} activity
        <motion.span animate={{ rotate: open ? 90 : 0 }} transition={transition}>
          <ChevronRight />
        </motion.span>
      </Button>
      {open && (
        <ol>
          <li>{context ? 'Attached ' + context.id + ' · ' + context.title : 'No page attached'}</li>
          {message.response?.context_usage && (
            <li>
              Context · {message.response.context_usage.used.toLocaleString()} of{' '}
              {message.response.context_usage.window.toLocaleString()} tokens
            </li>
          )}
          {firstTokenMs != null && <li>First text received in {duration(firstTokenMs)}</li>}
          <li>
            {error ? 'Response interrupted' : 'Response complete'} · {duration(elapsedMs)}
          </li>
        </ol>
      )}
    </div>
  )
}
export function AgentReply({ message, suggest }: { message: Reply; suggest?: (text: string) => void }) {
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
      <Activity message={message} />
      {(reply || message.response) && (
        <div aria-busy={!!pending}>
          <ReplyBoundary text={copy}>
            <Suspense fallback={<div role="status">Rendering…</div>}>
              <Response
                response={response}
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
            <div className="ar-tools">
              <CopyButton label="Copy response" text={copy} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
