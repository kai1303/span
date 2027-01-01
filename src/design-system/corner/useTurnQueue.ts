import { useEffect, useEffectEvent, useState } from 'react'
import type { AgentMessage, AskAgent } from './agent'
import type { Chat } from './chatStatus'

export type TurnRequest = {
  message: AgentMessage
  ask?: AskAgent
  recompose?: (text: string) => AgentMessage
}

type Entry = TurnRequest & { key: string; id: string; edit?: string; paused?: boolean }

// The captured agent and page belong to the queued question. Take conversation
// history at dispatch time so it includes the reply immediately before it.
export function useTurnQueue(chats: Chat[], current: string, start: (chat: Chat, turn: TurnRequest) => void) {
  const [entries, setEntries] = useState<Entry[]>([])
  const items = entries.filter((entry) => entry.id === current)
  const dispatch = useEffectEvent(start)
  useEffect(() => {
    if (!entries.length) return
    for (const chat of chats) {
      if (chat.messages.at(-1)?.pending) continue
      const next = entries.find((entry) => entry.id === chat.id)
      if (!next || next.paused || next.edit !== undefined) continue
      setEntries((all) => all.filter((entry) => entry !== next))
      dispatch(chat, next)
    }
  }, [entries, chats])
  function edit(key: string, value?: string, save = false) {
    const item = items.find((entry) => entry.key === key)
    if (!item) return
    const text = item.edit?.trim()
    const message =
      save && text && text !== item.message.text && item.recompose ? item.recompose(text) : item.message
    setEntries((all) => all.map((entry) => (entry.key === key ? { ...entry, message, edit: value } : entry)))
  }
  function pause(id: string, paused: boolean) {
    setEntries((all) => all.map((entry) => (entry.id === id ? { ...entry, paused } : entry)))
  }
  return {
    items,
    edit,
    pause,
    enqueue(id: string, request: TurnRequest) {
      const key = crypto.randomUUID()
      setEntries((all) => [...all, { ...request, id, key, paused: all.some((t) => t.id === id && t.paused) }])
    },
    cancel: (key: string) => setEntries((all) => all.filter((entry) => entry.key !== key)),
    discard: (id: string) => setEntries((all) => all.filter((entry) => entry.id !== id)),
  }
}
