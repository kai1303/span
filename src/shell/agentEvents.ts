import { z } from 'zod'
import type { AgentResponse } from '../design-system/replies/response.ts'
import { tool, message } from '../design-system/replies/response.ts'
import { outputs } from '../design-system/replies/outputs.ts'

type Item = NonNullable<AgentResponse['items']>[number]

function orderedItems(state: AgentResponse): Item[] {
  const items = state.items ? [...state.items] : []
  const seen = new Set(items.map((item) => item.type + ':' + item.id))
  function add(type: Item['type'], rows: { id: string }[]) {
    for (const { id } of rows) if (!seen.has(type + ':' + id)) items.push({ type, id })
  }
  add('tool', state.tools)
  add('message', state.messages)
  add('component', state.components)
  return items
}

// A provider may interleave snapshots with individual tool or message updates.
// Existing IDs retain their position. An older in-flight snapshot cannot reopen a finished item.
export function mergeSnapshot(previous: AgentResponse | undefined, next: AgentResponse): AgentResponse {
  if (!previous) return next
  function merge<T extends { id: string; status?: string }>(before: T[], after: T[], limit: number) {
    const rows = new Map(before.map((item) => [item.id, item]))
    for (const item of after) {
      const prior = rows.get(item.id)
      if (
        prior?.status &&
        ['complete', 'completed', 'interrupted'].includes(prior.status) &&
        ['streaming', 'calling', 'running'].includes(item.status ?? '')
      )
        continue
      rows.set(item.id, item)
    }
    if (rows.size > limit)
      throw Error('This response has too many items. Split the request into smaller steps.')
    return [...rows.values()]
  }
  const items = orderedItems(previous)
  const seen = new Set(items.map((item) => item.type + ':' + item.id))
  for (const item of orderedItems(next)) {
    const key = item.type + ':' + item.id
    if (seen.has(key)) continue
    seen.add(key)
    items.push(item)
  }
  return {
    ...previous,
    ...next,
    items,
    messages: merge(previous.messages, next.messages, 30),
    tools: merge(previous.tools, next.tools, 100),
    components: merge(previous.components, next.components, 30),
  }
}

export function applyEvent(
  previous: AgentResponse | undefined,
  event: Record<string, unknown>,
): AgentResponse {
  const state: AgentResponse = previous ?? { tools: [], messages: [], items: [], components: [] }
  const items = state.items ?? orderedItems(state)
  if (event.factoryReview) {
    if (!state.tools.some((t) => t.status === 'running' && t.name.startsWith('factory_'))) return state
    return { ...state, factoryReview: event.factoryReview }
  }
  if (event.outputs) return { ...state, outputs: outputs.parse(event.outputs) }
  if (event.commentary) {
    const next = message.parse(event.commentary)
    const index = state.messages.findIndex((m) => m.id === next.id)
    if (index >= 0) {
      const prior = state.messages[index]
      if (prior.phase !== 'commentary' || prior.status === 'complete') return state
      return { ...state, messages: state.messages.map((m, i) => (i === index ? next : m)) }
    }
    if (state.messages.length >= 30) return state
    return {
      ...state,
      messages: [...state.messages, next],
      items: [...items, { id: next.id, type: 'message' }],
    }
  }
  if (event.tool) {
    const next = tool.parse(event.tool)
    const index = state.tools.findIndex((t) => t.id === next.id)
    const prior = state.tools[index]
    if (prior) {
      if (prior.name !== next.name || (prior.status !== 'running' && prior.status !== 'calling')) return state
      if (!next.result && prior.result) next.result = prior.result
    } else if (state.tools.length >= 100) {
      throw Error('This turn exceeded 100 tools. Split the request into smaller steps.')
    }
    const success = next.status === 'completed' && next.outcome === 'success'
    return {
      ...state,
      factoryReview:
        next.name.startsWith('factory_') && next.status === 'completed' ? undefined : state.factoryReview,
      factorySession:
        success && next.name.startsWith('factory_') && event.factorySession
          ? z.uuid().parse(event.factorySession)
          : state.factorySession,
      proposal: success && next.name === 'span_draft_task' ? event.taskDraft : state.proposal,
      recordProposal:
        success && next.name === 'span_draft_record_update' ? event.recordUpdate : state.recordProposal,
      updateProposal:
        success && next.name === 'span_draft_task_update' ? event.taskUpdate : state.updateProposal,
      tools: prior ? state.tools.map((t, i) => (i === index ? next : t)) : [...state.tools, next],
      items: prior ? items : [...items, { id: next.id, type: 'tool' }],
    }
  }
  const delta = event.toolDelta as { id?: unknown; text?: unknown }
  const index = state.tools.findIndex((t) => t.id === delta?.id && t.status === 'running')
  if (index < 0 || typeof delta.text !== 'string') return state
  const current = state.tools[index]
  if ((current.result?.length ?? 0) >= 16000) return state
  const result = ((current.result ?? '') + delta.text).slice(0, 16000)
  return { ...state, tools: state.tools.map((t, i) => (i === index ? { ...current, result } : t)) }
}
