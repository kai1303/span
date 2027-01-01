import type { ReactNode } from 'react'
import { ReferenceText } from '../../design-system/corner/WorkReference'
import type { ThreadEntry } from '../../design-system/corner/agent'
import { AgentReply } from '../../design-system/replies/AgentReply'
import type { AgentResponse } from '../../design-system/replies/response'
import { applyEvent } from '../../shell/agentEvents'
import { testingTools } from './compactTesting'
import { reviewCommentary } from './compact'
import { CodingFiles } from './CodingPrompt'
import { DeliveryDetails } from './DeliveryDetails'
import { TestResults } from './TestResults'
import type { FactoryTurn, Visit } from './model'
import { taskTurns } from './taskConversation'

export function turnContent(activity: Record<string, unknown>[], step?: string) {
  let response: AgentResponse = { messages: [], tools: [], components: [], items: [], step }
  const inputs: string[] = []
  for (const event of activity) {
    if (typeof event.userInput === 'string') {
      inputs.push(event.userInput)
      continue
    }
    try {
      response = applyEvent(response, event)
    } catch {
      // A malformed older entry should not hide the rest of the transcript.
    }
  }
  return { response, inputs }
}

export type ReplyFooter = { turn: FactoryTurn; content: ReactNode }

export function taskReplies(visits: Visit[], footer?: ReplyFooter): ThreadEntry[] {
  return taskTurns(visits).flatMap((entry) => {
    const { turn, visit, position } = entry
    const id = visit.id + ':' + position
    // Parallel planning is supporting activity. Keep actual steering messages
    // in chronological order, even when the plan itself lives in run history.
    if (turn.testPlan) {
      const inputs = turn.activity.flatMap((event) =>
        typeof event.userInput === 'string' ? [event.userInput] : [],
      )
      if (turn.userMessage) inputs.unshift(turn.input)
      return inputs.map((input, i) => ({
        id: id + ':input:' + i,
        at: turn.started,
        content: (
          <div className="cp-message">
            <div className="cp-question">
              <ReferenceText text={input} />
            </div>
          </div>
        ),
      }))
    }
    const content = <WorkerReply {...entry}>{footer?.turn === turn && footer.content}</WorkerReply>
    return [{ id, at: turn.started, content }]
  })
}

export function TestPlanHistory({ visits }: { visits: Visit[] }) {
  return taskTurns(visits)
    .filter((entry) => entry.turn.testPlan)
    .map((entry) => (
      <div role="region" key={entry.position} aria-label="Test plan">
        <strong>Test plan</strong>
        <WorkerReply {...entry} />
      </div>
    ))
}

function WorkerReply({
  visit,
  turn,
  pending,
  earlier,
  section,
  evidence,
  files,
  progress,
  delivery,
  children,
}: ReturnType<typeof taskTurns>[number] & { children?: ReactNode }) {
  const { run } = visit
  const { response, inputs } = turnContent(
    turn.activity,
    turn.discussion ? 'Thinking…' : progress || visit.status,
  )
  // Worker instructions, automatic repair diagnostics and ticket titles aren't user questions.
  if (turn.userMessage || (turn.role === 'review' && turn.discussion)) inputs.unshift(turn.input)
  if (!turn.discussion && !turn.testPlan && (turn.role === 'review' || turn.role === 'testing')) {
    response.messages = response.messages.flatMap((message) => {
      if (message.phase !== 'commentary') return [message]
      const text = reviewCommentary(message.text)
      return text ? [{ ...message, text }] : []
    })
  }
  const running = pending && evidence?.running
  const checks = testingTools(response.tools, evidence, pending)
  response.tools = checks.tools
  // The preview supersedes the previous live commentary. Rebuild the complete
  // activity from the saved turn when it finishes.
  const answer = turn.output || (pending && !running ? turn.preview : '') || ''
  if (pending) {
    const latest = response.messages.filter((m) => m.phase === 'commentary').at(-1)
    response.messages = response.messages.filter(
      (m) => m.phase !== 'commentary' || (!answer && !running && m === latest),
    )
  }
  if (answer) {
    response.messages.push({
      id: 'answer',
      phase: 'final_answer',
      status: pending ? 'streaming' : 'complete',
      text: answer,
    })
    response.items?.push({ id: 'answer', type: 'message' })
  }
  const results = evidence && checks.showResults && (
    <TestResults run={run} turn={turn} evidence={evidence} pending={pending} />
  )
  const empty = !response.messages.length && !response.tools.length && !response.components.length
  const reply =
    empty && (!pending || evidence?.summary) ? (
      results
    ) : (
      <AgentReply message={{ response, reply: answer, pending, elapsedMs: turn.elapsedMs ?? undefined }}>
        {files && <CodingFiles files={files} visit={visit} turn={turn} />}
        {results}
        {delivery && <DeliveryDetails visit={visit} />}
        {children}
      </AgentReply>
    )
  return (
    <div className="sf-agent-turn" data-thread-anchor={visit.id} data-stage={turn.role}>
      {!turn.testPlan &&
        inputs.map((input, index) => (
          <div className="cp-message" key={index}>
            <div className="cp-question">
              <ReferenceText text={input} />
            </div>
          </div>
        ))}
      {section && (
        <small className="sf-turn-label" role="heading" aria-level={3}>
          {section}
        </small>
      )}
      {earlier && <small className="sf-past-check">Earlier result</small>}
      {!pending && progress && <div className="sf-progress">{progress}</div>}
      {reply}
      {delivery && empty && <DeliveryDetails visit={visit} />}
      {turn.shortened && <small>Some tool output was shortened.</small>}
    </div>
  )
}
