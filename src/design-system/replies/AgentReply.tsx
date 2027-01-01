import { responseBlocks, type AgentResponse, type RetryNotice } from './response'
import { Component, type ReactNode, lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight'
import { LoadingIndicator, Button, Collapse } from '../primitives'
import { useControlMotion } from '../motion'
import { CopyButton } from './CodeBlock'
import { plainReply } from './plainReply'
import { currentTool, toolSummary } from './toolSummary'
import { toolIcon } from './toolIcon'
import '@fontsource/lato/400.css'
import '@fontsource/lato/700.css'
import './reply.css'

const Response = lazy(() => import('./AgentResponse').then((m) => ({ default: m.AgentResponse })))
const states = {
  working: 'Working…',
  thinking: 'Thinking…',
  responding: 'Responding…',
  using_tools: 'Using tools…',
  retrying: 'Rate limited. Retrying shortly…',
}
type Reply = {
  context?: { id: string; title: string }
  reply?: string
  response?: AgentResponse
  activity?: AgentResponse['activity']
  retry?: RetryNotice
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
    return this.state.failed ? <p className="cp-local">{plainReply(this.props.text)}</p> : this.props.children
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

function RetryCountdown({ until, attempt, limit }: RetryNotice) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      if (time >= until) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [until])
  const seconds = Math.ceil((until - now) / 1000)
  return (
    <>
      Rate limited. Retrying<span aria-live="off">{seconds > 0 ? ` in ${seconds}s` : '…'}</span> · {attempt}{' '}
      of {limit}
    </>
  )
}

function ActivityContent({ response, streaming = false }: { response: AgentResponse; streaming?: boolean }) {
  return (
    <ReplyBoundary text="Activity unavailable">
      <Suspense fallback={<LoadingIndicator block label="Loading activity" />}>
        <Response response={response} section="activity" streaming={streaming} />
      </Suspense>
    </ReplyBoundary>
  )
}

function Activity({ message, response }: { message: Reply; response: AgentResponse }) {
  const { pending, reply, elapsedMs } = message
  const { reduced } = useControlMotion()
  const [open, toggle] = useState(false)
  const id = useId()
  const progress = pending && response.progressLabel
  const hasDetails = !!responseBlocks(response, 'activity').length
  if (pending && (!progress || !hasDetails)) {
    if (!progress && (response.tools.length || response.messages.length)) return null
    return (
      <div role="status" className="ar-working" data-running>
        {message.retry ? (
          <RetryCountdown {...message.retry} />
        ) : progress ? (
          progress + '…'
        ) : (
          (response.step ??
          states[response.activity ?? message.activity ?? (reply ? 'responding' : 'working')])
        )}
      </div>
    )
  }
  if ((!progress && elapsedMs == null) || !hasDetails) return null
  // A compact progress label hides the transcript until expanded. Keep
  // the active tool visible there and hand motion to its row on expansion.
  const current = progress && !open && currentTool(response.tools)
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
        {current && toolIcon(toolSummary(current, true), !reduced)}
        <span
          id={id + '-label'}
          role={progress ? 'status' : undefined}
          data-running={(!!progress && !open && !reduced) || undefined}
        >
          {progress
            ? progress + '…'
            : response.compactActivity
              ? response.deferred
                ? 'Activity'
                : workedLabel(elapsedMs ?? 0)
              : (response.deferred ? '' : workedLabel(elapsedMs ?? 0) + ' · ') +
                (open ? 'Hide activity' : 'View activity')}
        </span>
      </Button>
      <div id={id}>
        <Collapse open={open} preserve duration={0.18}>
          <div className="ar-activity-body">
            <ActivityContent response={response} streaming={!!progress && open} />
          </div>
        </Collapse>
      </div>
    </div>
  )
}
export function AgentReply({
  message,
  suggest,
  actions,
  children,
  activityOnly = false,
}: {
  activityOnly?: boolean
  message: Reply
  suggest?: (text: string) => void
  actions?: ReactNode
  children?: ReactNode
}) {
  const { reply, pending, elapsedMs } = message
  const arrival = useRef(pending)
  const next = message.response?.metadata?.next_input
  const response: AgentResponse = message.response ?? {
    messages: reply ? [{ id: 'reply', text: reply, status: pending ? 'streaming' : 'complete' }] : [],
    components: [],
    tools: [],
  }
  if (pending && response.progressLabel)
    return (
      <div className="ar-reply">
        <Activity message={message} response={response} />
        {actions}
      </div>
    )
  if (activityOnly) return <ActivityContent response={response} />
  if (!pending && response.deferred)
    return (
      <div className="ar-reply">
        <Activity message={message} response={response} />
        {children}
        {actions}
      </div>
    )
  const copy =
    reply || response.messages.map((m) => m.text).join('\n\n') || JSON.stringify(response.components, null, 2)
  if (!pending && elapsedMs == null && !message.response)
    return reply ? <p className="cp-local">{plainReply(reply)}</p> : null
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
          {children}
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
      {pending && actions}
    </div>
  )
}
