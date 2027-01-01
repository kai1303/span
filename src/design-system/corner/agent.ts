import type { TwoToneGlyph } from '../TwoToneIcon'
import type { ReactNode } from 'react'
import type { EntityIndex } from '../replies/AgentEntityCard'
import type { AgentResponse, RetryNotice } from '../replies/response'
import type { ChatFile } from './chatFiles'
import type { Attachment } from './attachments'
import type { LucideIcon } from 'lucide-react'

export type AgentContext = {
  id: string
  title: string
  href?: string
  icon?: LucideIcon
  glyph?: TwoToneGlyph
  keywords?: string
  mentionGroup?: string
  detail?: string
  reference?: 'ticket' | 'github' | 'repository'
  previewHref?: string
  summary?: string
  mention?: string
  viewKey?: string
}
export type SkillRef = { agent: string; id: string; name: string }
export type SkillCatalog = {
  agent: string
  label: string
  load: (signal: AbortSignal) => Promise<(SkillRef & { description: string; origin: string })[]>
}
export type SourceLink = { id: string; title: string; href: string }
export type ListSources = (signal: AbortSignal) => Promise<(SourceLink & { keywords?: string })[]>
export const promptLimit = 12000
export type MessagePart = string | AgentContext
export type AgentDraft = {
  sendMode?: string
  replyTarget?: string
  skill?: SkillRef
  sources?: SourceLink[]
  quote?: string
  text: string
  parts?: MessagePart[]
  context: boolean
  files?: Attachment[]
}
export type ThreadEntry = { id: string; at: number; content: ReactNode }
export type FollowUpReply = {
  pending?: boolean
  footer?: ReactNode
  id: string
  at: number
  reply: string
  elapsedMs: number
  response: AgentResponse
}
export type AgentMessage = ReturnType<typeof composeMessage> & {
  // Display-only result content is reconstructed from the associated record.
  footer?: ReactNode
  sentAt?: number
  entities?: EntityIndex
  agentLabel?: string
  answerSource?: string
  pending?: boolean
  error?: string
  elapsedMs?: number
  firstTokenMs?: number
  response?: AgentResponse
  activity?: AgentResponse['activity']
  retry?: RetryNotice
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
  const sources = draft.sources?.filter((link) => link.href !== context?.href)
  const reply =
    context && !draft.skill && !sources?.length && !draft.quote && !draft.files?.length
      ? respond?.(text)
      : undefined
  return {
    text,
    parts,
    skill: draft.skill,
    sources: sources?.length ? sources : undefined,
    quote: draft.quote,
    files: draft.files,
    tools: reply === undefined && access === 'files',
    spanMcp: reply === undefined && access === 'workspace' && !!context,
    context,
    reply: typeof reply === 'object' ? reply.summary : reply,
    localContent: typeof reply === 'object' ? reply.content : undefined,
  }
}

export type AgentQuery = {
  chatId?: string
  skill?: SkillRef
  sources?: SourceLink[]
  question: string
  quote?: string
  images?: string[]
  spanMcp?: boolean
  toolFiles?: ChatFile[]
  attached: boolean
  mentions?: string[]
  history: { question: string; answer: string }[]
  signal: AbortSignal
  onEntities?: (entities: EntityIndex) => void
  onAnswerSource?: (source: string) => void
  onReplace?: (text: string) => void
  onResponse?: (response: AgentResponse) => void
  onActivity?: (state: NonNullable<AgentResponse['activity']>, retry?: RetryNotice) => void
}
export type AskAgent = (query: AgentQuery) => AsyncIterable<string>

export function followUps(
  previous: AgentMessage[],
  context?: AgentContext,
  agentLabel?: string,
  spanMcp = false,
  sources: SourceLink[] = [],
  skill?: SkillRef,
) {
  const turns: AgentQuery['history'] = []
  if (!context?.href) return turns
  for (let i = previous.length - 1; i >= 0 && turns.length < 3; i--) {
    const m = previous[i]
    if (
      m.skill?.id !== skill?.id ||
      (m.sources?.length ?? 0) !== sources.length ||
      sources.some((link, index) => m.sources?.[index]?.href !== link.href) ||
      m.localContent !== undefined ||
      !!m.spanMcp !== spanMcp ||
      m.context?.href !== context.href ||
      m.context?.viewKey !== context.viewKey ||
      m.agentLabel !== agentLabel
    )
      break
    if (m.reply && !m.error && !m.pending) {
      const session = spanMcp && m.response?.factorySession
      const answer = session ? '[Factory session ' + session + '] ' + m.reply : m.reply
      turns.unshift({
        question: (m.quote ? m.text + '\nQuoted passage: ' + m.quote : m.text).slice(0, 500),
        answer: answer.slice(0, 1000),
      })
    }
  }
  return turns
}

export function messageTitle(message: AgentMessage) {
  if (message.text) return message.text
  const files = message.files ?? []
  if (!files.length) return 'New chat'
  return files[0].file.name + (files.length > 1 ? ' +' + (files.length - 1) : '')
}

// Display only. messageTitle also supplies the complete text for persisted turns.
export function automaticTitle(text: string) {
  const line = text
    .trimStart()
    .split(/[\r\n\u2028\u2029]/, 1)[0]
    .trimEnd()
    .replace(/\s+/g, ' ')
  const chars = [...line]
  if (chars.length <= 72) return line || 'New chat'
  const space = chars.lastIndexOf(' ', 70)
  return chars.slice(0, space >= 36 ? space : 71).join('') + '…'
}

export const titleLimit = 160

export function validTitle(value: string) {
  const title = value.trim()
  if (!title || [...title].length > titleLimit || /[\p{Cc}\u2028\u2029]/u.test(title)) return
  return title
}
