import type { AgentResponse } from '../design-system/replies/response.ts'
import { tool, message } from '../design-system/replies/response.ts'
import { outputs } from '../design-system/replies/outputs.ts'

export function applyEvent(
  previous: AgentResponse | undefined,
  event: Record<string, unknown>,
): AgentResponse {
  const state: AgentResponse = previous ?? { tools: [], messages: [], items: [], components: [] }
  const items = state.items ?? []
  if (event.outputs) return { ...state, outputs: outputs.parse(event.outputs) }
  if (event.commentary) {
    const next = message.parse(event.commentary)
    if (state.messages.some((m) => m.id === next.id) || state.messages.length >= 30) return state
    return {
      ...state,
      messages: [...state.messages, next],
      items: [...items, { id: next.id, type: 'message' }],
    }
  }
  if (event.tool) {
    const next = tool.parse(event.tool)
    const index = state.tools.findIndex((t) => t.id === next.id)
    if (index >= 0) {
      const previous = state.tools[index]
      if (previous.status !== 'running' && previous.status !== 'calling') return state
      if (!next.result && previous.result) next.result = previous.result
      return { ...state, tools: state.tools.map((t, i) => (i === index ? next : t)) }
    }
    if (state.tools.length >= 100)
      throw Error('This turn exceeded 100 tools. Split the request into smaller steps.')
    return { ...state, tools: [...state.tools, next], items: [...items, { id: next.id, type: 'tool' }] }
  }
  const delta = event.toolDelta as { id?: unknown; text?: unknown }
  const index = state.tools.findIndex((t) => t.id === delta?.id && t.status === 'running')
  if (index < 0 || typeof delta.text !== 'string') return state
  const current = state.tools[index]
  if ((current.result?.length ?? 0) >= 16000) return state
  const result = ((current.result ?? '') + delta.text).slice(0, 16000)
  return { ...state, tools: state.tools.map((t, i) => (i === index ? { ...current, result } : t)) }
}
