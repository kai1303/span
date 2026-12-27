import type { AgentResponse } from '../replies/response'
import type { ChatFile } from './chatFiles'
import type { Attachment } from './attachments'
import type { LucideIcon } from 'lucide-react'

export type AgentContext = {
  id: string
  title: string
  href?: string
  icon?: LucideIcon
  mention?: string
}
export type MessagePart = string | AgentContext
export type AgentDraft = {
  text: string
  parts?: MessagePart[]
  context: boolean
  tools?: boolean
  files?: Attachment[]
}
export type AgentMessage = ReturnType<typeof composeMessage> & {
  agentLabel?: string
  pending?: boolean
  error?: string
  elapsedMs?: number
  firstTokenMs?: number
  response?: AgentResponse
  activity?: AgentResponse['activity']
}

export function composeMessage(
  draft: AgentDraft,
  current?: AgentContext,
  respond?: (text: string) => string | undefined,
) {
  const context = draft.context && current ? { ...current } : undefined
  const text = draft.text.trim()
  const parts = draft.parts
    ?.map((part, i, all) => {
      if (typeof part !== 'string') return part
      const first = i === 0 ? part.trimStart() : part
      return i === all.length - 1 ? first.trimEnd() : first
    })
    .filter(Boolean)
  return {
    text,
    parts,
    files: draft.files,
    tools: draft.tools,
    context,
    reply: context && !draft.tools ? respond?.(text) : undefined,
  }
}

export type AgentQuery = {
  question: string
  toolFiles?: ChatFile[]
  attached: boolean
  mentions?: string[]
  history: { question: string; answer: string }[]
  signal: AbortSignal
  onResponse?: (response: AgentResponse) => void
  onActivity?: (state: NonNullable<AgentResponse['activity']>) => void
}
export type AskAgent = (query: AgentQuery) => AsyncIterable<string>

export function followUps(previous: AgentMessage[], context?: AgentContext, agentLabel?: string) {
  const turns: AgentQuery['history'] = []
  if (!context?.href) return turns
  for (let i = previous.length - 1; i >= 0 && turns.length < 3; i--) {
    const m = previous[i]
    if (m.context?.href !== context.href || m.agentLabel !== agentLabel) break
    if (m.reply && !m.error && !m.pending)
      turns.unshift({ question: m.text.slice(0, 500), answer: m.reply.slice(0, 1000) })
  }
  return turns
}

export function messageTitle(message: AgentMessage) {
  if (message.text) return message.text
  const files = message.files ?? []
  if (!files.length) return 'New chat'
  return files[0].file.name + (files.length > 1 ? ' +' + (files.length - 1) : '')
}
