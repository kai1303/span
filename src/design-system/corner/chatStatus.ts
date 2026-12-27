import type { AgentMessage } from './agent.ts'

export type Chat = { id: string; messages: AgentMessage[]; unread?: 'ready' | 'failed' }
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

export function markRead(chats: Chat[], id: string) {
  return chats.map((chat) => (chat.id === id ? { ...chat, unread: undefined } : chat))
}

export function chatLabel(chat: Chat) {
  if (chat.unread === 'failed') return 'Failed · '
  if (chat.unread) return 'Unread · '
  return chat.messages.at(-1)?.pending ? 'Working · ' : ''
}

// A finished reply stays discoverable even if another conversation is streaming.
export function agentStatus(chats: Chat[], visibleId?: string): AgentStatus | undefined {
  const background = chats.filter((c) => c.id !== visibleId)
  const unread = background.filter((c) => c.unread)
  const failed = unread.find((c) => c.unread === 'failed')
  const target = failed ?? unread[0] ?? background.find((c) => c.messages.at(-1)?.pending)
  if (!target) return
  const count = unread.length
  const state = target.unread ?? 'working'
  let label = state === 'failed' ? 'Agent response failed' : 'New Agent reply'
  if (state === 'working') label = 'Agent is working'
  if (count > 1) label = count + ' unread Agent updates' + (failed ? ' including a failed response' : '')
  return { state, count, target: target.id, label }
}
