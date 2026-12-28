import { agentCards } from './agentCards.ts'
import { briefingInputs } from '../domains/workspace/home/briefingInputs.ts'
import type { AgentId } from '../domains/workspace/agents.ts'
import type { AgentQuery } from '../design-system/corner/agent.ts'
import { journeyCommand } from './journeyCommand.ts'
import { hiringCommand } from '../domains/hiring/hiringBrief.ts'
import { asksScenario } from './scenarioQuestion.ts'
import { asksForecast, evidence } from './agentEvidence.ts'
import type { AgentSource } from './agentContext.ts'
import { allowTraversal } from './agentGraph.ts'
import { asksTimeline, type Claim } from '../domains/workspace/knowledge.ts'

// Only direct file requests or a chat with file copies need the isolated file session.
export function chatAccess(text: string, hasFiles: boolean) {
  if (hasFiles) return 'files'
  const request = text.replace(/^(?:(?:can|could|would) you\s+)?(?:please\s+)?/i, '')
  if (!/^(?:create|write|save|export|generate|make)\s/i.test(request)) return 'workspace'
  if (/^(?:create|write|make)\s+(?:an? |the )?(?:new )?(?:task|issue|ticket|project)\b/i.test(request))
    return 'workspace'
  const target =
    /\b(?:text file|markdown file|csv file|json file)\b|[\w-]+\.(?:md|txt|csv|json|yaml|yml|tsv|xml|html|log)\b/i
  return target.test(request) ? 'files' : 'workspace'
}

export function requestBody(
  source: AgentSource,
  { question, attached, history, mentions, toolFiles, spanMcp }: AgentQuery,
  agent?: AgentId,
) {
  // A local hiring command may survive navigation or context removal as a draft.
  if (hiringCommand.test(question.trim()))
    throw Error('Open Hiring and attach page context without files to check hiring status locally.')
  if (journeyCommand(question, source.page?.key))
    throw Error('Attach page context without files to scan onboarding and offboarding locally.')
  const context = attached ? evidence(source, question, mentions) : undefined
  const body = context ? { question, context, history } : { question }
  if (agent && agent !== 'codex' && toolFiles) throw Error('Tools require Codex.')
  if (spanMcp && (agent !== 'codex' || toolFiles)) throw Error('Span MCP requires Codex with file Tools off.')
  return {
    ...body,
    ...(spanMcp ? { spanMcp: true } : {}),
    ...(agent ? { agent } : {}),
    ...(toolFiles ? { toolFiles } : {}),
  }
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

export async function loadKnowledge(
  endpoint: string,
  signal: AbortSignal,
  timeline = false,
): Promise<Claim[]> {
  if (!/\/(personal|ic)$/.test(endpoint)) return []
  try {
    const response = await fetch(endpoint + '/ai-sync/knowledge' + (timeline ? '/timeline' : ''), {
      cache: 'no-store',
      signal,
    })
    if (response.ok) {
      const claims = await response.json()
      if (Array.isArray(claims)) return claims.filter((c) => c.approved === true)
    }
  } catch {
    signal.throwIfAborted()
  }
  // Unavailable evidence must never be reused from an earlier turn.
  return []
}

export async function* askAgent(endpoint: string, source: AgentSource, query: AgentQuery, agent?: AgentId) {
  const briefing =
    query.attached &&
    !source.item &&
    !source.id &&
    !query.mentions?.length &&
    ((source.page.key === 'home' &&
      (asksForecast(query.question) ||
        asksScenario(query.question) ||
        /\b(?:(?:daily|morning) briefing|root causes?|downstream impacts?|recovery actions?|impact analysis)\b/i.test(
          query.question,
        ))) ||
      (source.page.key === 'inbox' && source.view?.layout === 'Daily briefing'))
      ? await briefingInputs(endpoint, query.signal)
      : undefined
  const claims = briefing
    ? briefing.claims
    : query.attached && allowTraversal(source) && (!source.id || source.item?.id === source.id)
      ? await loadKnowledge(endpoint, query.signal, asksTimeline(query.question))
      : []
  const body = requestBody({ ...source, claims, briefing }, query, agent)
  if ('context' in body) query.onEntities?.(agentCards(body.context))
  const response = await fetch(endpoint + '/answers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(body),
    signal: query.signal,
  }).catch(() => {
    throw Error('Cannot reach the Span API. Check that it is running.')
  })
  yield* answerText(response, query)
}
