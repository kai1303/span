import { automaticTitle, type AgentDraft, type AgentMessage } from './agent.ts'

type Title = { title: string; titleRevision: number }
export type ChatSummary = Title & { id: string; unread?: 'ready' | 'failed' }
export type Chat = ChatSummary & { messages: AgentMessage[]; unreadTurn?: string; renaming?: boolean }

export function conversationTitle(chat?: ChatSummary, sessionTitle?: string) {
  if (!chat) return 'New chat'
  if (chat.titleRevision) return chat.title
  return automaticTitle(sessionTitle?.trim() || chat.title)
}

export type AgentStatus = {
  state: 'working' | 'ready' | 'failed'
  target: string
  count: number
  label: string
}

export function completion(message: Partial<AgentMessage>, canceled: boolean): Chat['unread'] {
  if (canceled || message.pending) return
  if (message.error) return 'failed'
  if (message.reply || message.response) return 'ready'
}

export function markRead(chats: Chat[], id: string, turn?: string) {
  return chats.map((chat) =>
    chat.id === id && chat.unreadTurn === turn ? { ...chat, unread: undefined, unreadTurn: undefined } : chat,
  )
}

export function chatLabel(chat: Chat | ChatSummary) {
  if (chat.unread === 'failed') return 'Failed · '
  return 'messages' in chat && chat.messages.at(-1)?.pending ? 'Working · ' : ''
}

// A finished reply stays discoverable even if another conversation is streaming.
export function agentStatus(chats: (Chat | ChatSummary)[], visibleId?: string): AgentStatus | undefined {
  const background = chats.filter((c) => c.id !== visibleId)
  const unread = background.filter((c) => c.unread)
  const failed = unread.find((c) => c.unread === 'failed')
  const target = failed ?? unread[0] ?? background.find((c) => 'messages' in c && c.messages.at(-1)?.pending)
  if (!target) return
  const count = unread.length
  const state = target.unread ?? 'working'
  let label = state === 'failed' ? 'Agent response failed' : 'New Agent reply'
  if (state === 'working') label = 'Agent is working'
  if (count > 1) label = count + ' unread Agent updates' + (failed ? ' including a failed response' : '')
  return { state, count, target: target.id, label }
}

// The gallery can use the same panel without a workspace or a persistence adapter.
export type ChatHistory = {
  draft: (id: string) => AgentDraft | undefined
  saveDraft: (id: string, draft?: AgentDraft) => void
  initial: { id: string; context: boolean; mode: 'open' | 'full' | 'minimized' | 'closed' }
  remember: (id: string, context: boolean, mode: ChatHistory['initial']['mode']) => void
  list: (signal: AbortSignal) => Promise<ChatSummary[]>
  read: (id: string, signal: AbortSignal) => Promise<Chat>
  rename: (id: string, title: string, titleRevision: number) => Promise<Title & { stale?: boolean }>
  save: (id: string, key: string, message: AgentMessage, unread: boolean) => Promise<void>
  markRead: (id: string, turn: string) => Promise<void>
  remove: (id: string) => Promise<void>
}
