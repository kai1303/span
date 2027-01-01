import { investigationReport } from './investigationReport.ts'
import { asksInvestigation, investigationQuestion, investigationTarget } from './agentIssue.ts'
import { resolveSources } from './agentSources.ts'
import { agentCards } from './agentCards.ts'
import { graphAnswer } from './agentGraphAnswer.ts'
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
  { question, attached, history, mentions, toolFiles, spanMcp, images, quote, skill }: AgentQuery,
  agent?: AgentId,
  model?: string,
) {
  // A local hiring command may survive navigation or context removal as a draft.
  if (hiringCommand.test(question.trim()))
    throw Error('Open Hiring and attach page context without files to check hiring status locally.')
  if (journeyCommand(question, source.page?.key))
    throw Error('Attach page context without files to scan onboarding and offboarding locally.')
  if (images?.length && agent && agent !== 'codex') throw Error('Choose Codex to send screenshots.')
  if (skill && skill.agent !== agent) throw Error('Choose a skill for this agent.')
  const target = investigationTarget(question)
  if (
    target &&
    (!attached || source.item?.kind !== 'issue' || source.item.id !== target || source.id !== target)
  )
    throw Error('Open the original issue and attach its page context to investigate.')
  const investigation = attached && source.item?.kind === 'issue' && asksInvestigation(question)
  if (
    investigation &&
    (toolFiles || !allowTraversal(source) || !source.items.some((r) => r.id === source.item?.id))
  )
    throw Error('Open the issue and attach page context without file tools to investigate.')
  const context = attached ? evidence(source, question, mentions) : undefined
  if (investigation) {
    if (
      !context?.graphTrace ||
      !('issueInvestigation' in context.graphTrace) ||
      !context.graphTrace.issueInvestigation
    )
      throw Error('Reopen this issue to refresh its investigation context.')
    question = investigationQuestion(question, !!spanMcp)
    history = []
  }
  const body = context ? { question, context, history } : { question }
  if (agent && agent !== 'codex' && toolFiles) throw Error('Tools require Codex.')
  if (spanMcp && (agent !== 'codex' || toolFiles)) throw Error('Span MCP requires Codex with file Tools off.')
  return {
    ...body,
    ...(skill ? { skill } : {}),
    ...(quote ? { quote } : {}),
    ...(images?.length ? { images } : {}),
    ...(spanMcp ? { spanMcp: true } : {}),
    ...(agent ? { agent } : {}),
    ...(agent && model ? { model } : {}),
    ...(toolFiles ? { toolFiles } : {}),
  }
}

export async function* answerText(
  response: Response,
  query?: Pick<AgentQuery, 'onActivity' | 'onResponse' | 'onReplace'>,
  observe?: ReturnType<typeof investigationReport>['observe'],
) {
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
        observe?.(event)
        if (
          event.status === 'thinking' ||
          event.status === 'working' ||
          event.status === 'responding' ||
          event.status === 'retrying' ||
          event.status === 'using_tools'
        ) {
          const { retryAfterSeconds, attempt, limit } = event
          const retry =
            event.status === 'retrying' &&
            [retryAfterSeconds, attempt, limit].every(Number.isSafeInteger) &&
            retryAfterSeconds > 0 &&
            retryAfterSeconds <= 300 &&
            attempt > 0 &&
            attempt <= limit &&
            limit <= 10
              ? { until: Date.now() + retryAfterSeconds * 1000, attempt, limit }
              : undefined
          query?.onActivity?.(event.status, retry)
        }
        if (
          (event.factoryReview || event.tool || event.toolDelta || event.commentary || event.outputs) &&
          query?.onResponse
        ) {
          const { applyEvent } = await import('./agentEvents.ts')
          state = applyEvent(state, event)
          query.onResponse(state)
        }
        if (event.response && query?.onResponse) {
          const { parseResponse } = await import('../design-system/replies/response.ts')
          const snapshot = parseResponse(event.response)
          const { mergeSnapshot } = await import('./agentEvents.ts')
          state = mergeSnapshot(state, snapshot)
          query.onResponse(state)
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
          if (event.replace === true) {
            if (!query?.onReplace) throw Error('The agent corrected a previous response. Please try again.')
            query.onReplace(event.text)
          } else yield event.text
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

// Span resolves the native thread from the visit. Never replay chat history into it.
export async function* askFactoryAgent(
  endpoint: string,
  id: string,
  role: string,
  attempt: number,
  query: AgentQuery,
  model?: string,
  effort?: string,
) {
  if (query.images?.length || query.toolFiles || query.mentions?.length || query.sources?.length)
    throw Error('Send a text message to this Factory session.')
  const { question, quote, signal, skill } = query
  const response = await fetch(endpoint + '/factory/runs/' + encodeURIComponent(id) + '/answers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ role, attempt, question, quote, history: [], skill, model, effort }),
  })
  yield* answerText(response, query)
}

export async function* askAgent(
  endpoint: string,
  source: AgentSource,
  query: AgentQuery,
  agent?: AgentId,
  read?: Parameters<typeof resolveSources>[1],
  model?: string,
  triage?: { chat: string; run?: string; factoryProfile?: import('../domains/factory/factoryProfiles').FactoryProfile },
  effort?: string,
) {
  const briefing =
    query.attached &&
    !source.graphNode &&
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
  const body = requestBody({ ...source, claims, briefing }, query, agent, model)
  if ('context' in body) {
    query.onEntities?.(agentCards(body.context))
    // The company demo opts in at build time. Other example sessions can opt in
    // per tab. Personal workspaces and explicit live questions keep their provider.
    const quick =
      new URLSearchParams(globalThis.location?.search).get('quickGraph') ??
      import.meta.env?.VITE_SPAN_QUICK_GRAPH
    if (
      quick === '1' &&
      endpoint === '/api/v1/workspaces/example' &&
      agent === 'codex' &&
      source.page.key === 'knowledge' &&
      !query.toolFiles &&
      !query.images &&
      !query.quote &&
      !query.skill &&
      !query.sources?.length &&
      !query.mentions?.length &&
      !source.graphNode &&
      !source.item &&
      body.context
    ) {
      query.signal.throwIfAborted()
      const answer = graphAnswer(body.context, query.question)
      if (answer) {
        query.onAnswerSource?.('Span graph')
        yield answer
        return
      }
    }
  }
  if (query.sources?.length && !read) throw Error('Unable to load attached sources.')
  const sources =
    query.sources?.length && read
      ? await resolveSources(source, read, query.sources, query.question, query.signal)
      : undefined
  const response = await fetch(endpoint + '/answers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ ...body, sources, triage, effort, ...(triage && model === '' ? { model } : {}) }),
    signal: query.signal,
  }).catch(() => {
    throw Error('Cannot reach the Span API. Check that it is running.')
  })
  const context = 'context' in body ? body.context : undefined
  const trace = context?.graphTrace
  if (!context || !trace || !('issueInvestigation' in trace) || !trace.issueInvestigation) {
    yield* answerText(response, query)
    return
  }
  const report = investigationReport(context, trace, sources)
  query.onAnswerSource?.('Issue investigation')
  let answer = ''
  let interruption: string | undefined
  // Stream tool progress immediately, but never expose unchecked model links or widgets.
  try {
    const stream = answerText(
      response,
      {
        onActivity: query.onActivity,
        onReplace(text) {
          answer = text
        },
        onResponse(value) {
          const final = value.messages.filter((m) => m.phase !== 'commentary')
          if (final.length) answer = final.map((m) => m.text).join('\n')
          query.onResponse?.({ messages: [], components: [], tools: value.tools })
        },
      },
      report.observe,
    )
    for await (const text of stream) {
      if (!answer) query.onActivity?.('responding')
      answer += text
    }
  } catch (error) {
    query.signal.throwIfAborted()
    if (!(error instanceof Error)) throw error
    if (error.message.includes('ten-call limit'))
      interruption = 'The lookup budget ran out before the agent finished.'
    else if (error.message.includes('agent timed out'))
      interruption = 'The agent timed out before finishing the investigation.'
    else throw error
  }
  query.signal.throwIfAborted()
  yield report.finish(answer, interruption)
}
