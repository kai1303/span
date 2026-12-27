import type { AgentId } from '../domains/workspace/agents.ts'
import type { AgentQuery } from '../design-system/corner/agent.ts'
import { evidence } from './agentEvidence.ts'
import type { AgentSource } from './agentContext.ts'

export function requestBody(
  source: AgentSource,
  { question, attached, history, mentions, toolFiles }: AgentQuery,
  agent?: AgentId,
) {
  const context = attached ? evidence(source, question, mentions) : undefined
  const body = context ? { question, context, history } : { question }
  if (agent && agent !== 'codex' && toolFiles) throw Error('Tools require Codex.')
  return { ...body, ...(agent ? { agent } : {}), ...(toolFiles ? { toolFiles } : {}) }
}

export async function* answerText(response: Response, query?: Pick<AgentQuery, 'onActivity' | 'onResponse'>) {
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw Error(problem?.title || 'Span Agent is unavailable. Check the local API.')
  }
  if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson'))
    throw Error('Restart the Span API to enable agents.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  let hasText = false
  let state: import('../design-system/replies/response.ts').AgentResponse | undefined
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (pending + value).split('\n')
      pending = lines.pop()!
      for (const line of lines) {
        const event = JSON.parse(line)
        if (event.error) throw Error(event.error)
        if (
          event.status === 'thinking' ||
          event.status === 'working' ||
          event.status === 'responding' ||
          event.status === 'using_tools'
        )
          query?.onActivity?.(event.status)
        if ((event.tool || event.toolDelta || event.commentary || event.outputs) && query?.onResponse) {
          const { applyEvent } = await import('./agentEvents.ts')
          state = applyEvent(state, event)
          query.onResponse(state)
        }
        if (event.response && query?.onResponse) {
          const { parseResponse } = await import('../design-system/replies/response.ts')
          const snapshot = parseResponse(event.response)
          query.onResponse(snapshot)
          if (
            snapshot.messages.length ||
            snapshot.components.length ||
            snapshot.tools.length ||
            snapshot.outputs
          )
            hasText = true
        }
        if (event.done && hasText) return
        if (typeof event.text === 'string') {
          if (event.text.trim()) hasText = true
          yield event.text as string
        }
      }
    }
    throw Error('The reply was interrupted. Please try again.')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function* askAgent(endpoint: string, source: AgentSource, query: AgentQuery, agent?: AgentId) {
  const response = await fetch(endpoint + '/answers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(requestBody(source, query, agent)),
    signal: query.signal,
  }).catch(() => {
    throw Error('Cannot reach the Span API. Check that it is running.')
  })
  yield* answerText(response, query)
}
