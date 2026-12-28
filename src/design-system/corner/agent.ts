import type { ReactNode } from 'react'
import type { EntityIndex } from '../replies/AgentEntityCard'
import type { AgentResponse } from '../replies/response'
import type { ChatFile } from './chatFiles'
import type { Attachment } from './attachments'
import type { LucideIcon } from 'lucide-react'

export type AgentContext = {
  id: string
  title: string
  href?: string
  icon?: LucideIcon
  keywords?: string
  mention?: string
  viewKey?: string
}
export type MessagePart = string | AgentContext
export type AgentDraft = {
  text: string
  parts?: MessagePart[]
  context: boolean
  files?: Attachment[]
}
export type AgentMessage = ReturnType<typeof composeMessage> & {
  entities?: EntityIndex
  agentLabel?: string
  pending?: boolean
  error?: string
  elapsedMs?: number
  firstTokenMs?: number
  response?: AgentResponse
  activity?: AgentResponse['activity']
}

export type LocalReply = string | { summary: string; content: ReactNode }

export function composeMessage(
  draft: AgentDraft,
  current?: AgentContext,
  respond?: (text: string) => LocalReply | undefined,
  access?: 'workspace' | 'files',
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
  const reply = context && !draft.files?.length ? respond?.(text) : undefined
  return {
    text,
    parts,
    files: draft.files,
    tools: reply === undefined && access === 'files',
    spanMcp: reply === undefined && access === 'workspace' && !!context,
    context,
    reply: typeof reply === 'object' ? reply.summary : reply,
    localContent: typeof reply === 'object' ? reply.content : undefined,
  }
}

export type AgentQuery = {
  question: string
  spanMcp?: boolean
  toolFiles?: ChatFile[]
  attached: boolean
  mentions?: string[]
  history: { question: string; answer: string }[]
  signal: AbortSignal
  onEntities?: (entities: EntityIndex) => void
  onResponse?: (response: AgentResponse) => void
  onActivity?: (state: NonNullable<AgentResponse['activity']>) => void
}
export type AskAgent = (query: AgentQuery) => AsyncIterable<string>

export function followUps(
  previous: AgentMessage[],
  context?: AgentContext,
  agentLabel?: string,
  spanMcp = false,
) {
  const turns: AgentQuery['history'] = []
  if (!context?.href) return turns
  for (let i = previous.length - 1; i >= 0 && turns.length < 3; i--) {
    const m = previous[i]
    if (
      m.localContent !== undefined ||
      !!m.spanMcp !== spanMcp ||
      m.context?.href !== context.href ||
      m.context?.viewKey !== context.viewKey ||
      m.agentLabel !== agentLabel
    )
      break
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
