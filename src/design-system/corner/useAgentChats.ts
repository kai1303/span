import { useEffect, useRef, useState } from 'react'
import { chatFiles } from './chatFiles'
import { followUps, type AgentMessage, type AskAgent } from './agent'
import { agentStatus, completion, markRead, type Chat } from './chatStatus'

export function useAgentChats(open: boolean, ask?: AskAgent) {
  const [chats, setChats] = useState<Chat[]>([])
  const [current, select] = useState('')
  const chat = chats.find((c) => c.id === current)
  const status = agentStatus(chats, open ? current : undefined)
  useEffect(() => {
    if (!open || !chat?.unread) return
    function acknowledge() {
      if (!document.hidden) setChats((all) => markRead(all, current))
    }
    acknowledge()
    document.addEventListener('visibilitychange', acknowledge)
    return () => document.removeEventListener('visibilitychange', acknowledge)
  }, [current, chat?.unread, open])

  const requests = useRef(new Map<string, AbortController>())
  useEffect(() => {
    const active = requests.current
    return () => {
      for (const controller of active.values()) controller.abort()
    }
  }, [])

  async function submit(message: AgentMessage, fresh = false) {
    const id = fresh ? crypto.randomUUID() : (chat?.id ?? crypto.randomUUID())
    if (requests.current.has(id)) return
    const previous = fresh ? [] : (chat?.messages ?? [])
    const pending =
      !!ask && !!(message.text || (message.tools && message.files?.length)) && message.reply === undefined
    const messages = [...previous, { ...message, pending }]
    setChats((all) => [{ id, messages }, ...all.filter((c) => c.id !== id)])
    select(id)
    if (!ask || !pending) return

    const controller = new AbortController()
    requests.current.set(id, controller)
    const { signal } = controller
    let entities: AgentMessage['entities']
    // Only one request per chat, even if the user navigates or switches threads.
    function update(patch: Partial<AgentMessage>) {
      const unread = completion(patch, signal.aborted)
      setChats((all) =>
        all.map((c) =>
          c.id !== id ? c : { id, unread, messages: [...previous, { ...message, entities, ...patch }] },
        ),
      )
    }
    const start = performance.now()
    let firstTokenMs: number | undefined
    let reply = ''
    let response: AgentMessage['response']

    try {
      const history = followUps(previous, message.context, message.agentLabel, message.spanMcp)
      const toolFiles = message.tools ? await chatFiles(previous, message.files) : undefined
      signal.throwIfAborted()
      for await (const token of ask({
        question: message.text || 'Summarize the attached text files. Do not modify them.',
        toolFiles,
        attached: !!message.context,
        spanMcp: message.spanMcp,
        mentions: message.parts?.flatMap((part) =>
          typeof part !== 'string' && part.href ? [part.href] : [],
        ),
        history,
        signal,
        onEntities(value) {
          entities = value
        },
        onResponse(value) {
          if (signal.aborted) return
          response = value
          if (value.messages.length) firstTokenMs ??= performance.now() - start
          update({
            response,
            reply,
            activity: value.tools.some((t) => t.status === 'running') ? 'using_tools' : 'working',
            pending: true,
          })
        },
        onActivity(activity) {
          if (!signal.aborted) update({ activity, reply, response, pending: true })
        },
      })) {
        if (signal.aborted) break
        if (token) firstTokenMs ??= performance.now() - start
        reply += token
        update({ reply, response, pending: true })
      }
      signal.throwIfAborted()
      update({ reply, response, firstTokenMs, elapsedMs: performance.now() - start })
    } catch (error) {
      update({
        reply,
        response,
        firstTokenMs,
        elapsedMs: performance.now() - start,
        error: signal.aborted
          ? 'Response stopped.'
          : error instanceof Error
            ? error.message
            : 'Unable to answer.',
      })
    } finally {
      requests.current.delete(id)
    }
  }
  return { chats, chat, status, select, submit, stop: () => requests.current.get(current)?.abort() }
}
