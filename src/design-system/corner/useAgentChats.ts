import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { chatFiles } from './chatFiles'
import { chatImages, isImage } from './chatImages'
import { useTurnQueue, type TurnRequest } from './useTurnQueue'
import { automaticTitle, followUps, messageTitle, type AgentMessage, type AskAgent } from './agent'
import {
  agentStatus,
  completion,
  markRead,
  type Chat,
  type ChatHistory,
  type ChatSummary,
} from './chatStatus'

export function useAgentChats(
  open: boolean,
  ask?: AskAgent,
  archive?: ChatHistory,
  capture?: (draftId: string, chatId: string) => AskAgent,
  boundId?: string,
  relatedIds?: ReadonlyMap<string, number>,
) {
  const [chats, setChats] = useState<Chat[]>([])
  const [selected, select] = useState(archive?.initial.id ?? '')
  const current = boundId ?? selected
  const [saved, setSaved] = useState<ChatSummary[]>([])
  const [issue, report] = useState('')
  // List and detail reads can finish in either order. Never pair an old title with a new revision.
  const summaries = new Map(saved.map((row) => [row.id, row]))
  const live = chats.map((chat) => {
    const summary = summaries.get(chat.id)
    summaries.delete(chat.id)
    return summary && summary.titleRevision >= chat.titleRevision
      ? { ...chat, title: summary.title, titleRevision: summary.titleRevision }
      : chat
  })
  const chat = live.find((c) => c.id === current)
  // A bound conversation can be opened before its first saved turn.
  const [listed, setListed] = useState(!archive)
  const loading = !!current && !chat && (!boundId || !listed || saved.some((row) => row.id === current))
  useEffect(() => {
    if (!archive) return
    const request = new AbortController()
    archive
      .list(request.signal)
      .then((rows) => {
        if (!request.signal.aborted) setSaved(rows)
      })
      .catch(() => {
        if (!request.signal.aborted) report('Chat history is unavailable.')
      })
      .finally(() => {
        if (!request.signal.aborted) setListed(true)
      })
    return () => request.abort()
  }, [archive])

  useEffect(() => {
    if (!archive || !loading || (boundId && !listed)) return
    const request = new AbortController()
    archive
      .read(current, request.signal)
      .then((thread) => {
        if (!request.signal.aborted) setChats((all) => [...all, thread])
      })
      .catch(() => {
        if (request.signal.aborted) return
        report('Couldn’t open the saved chat.')
        if (boundId) setSaved((rows) => rows.filter((row) => row.id !== current))
        else select('')
      })
    return () => request.abort()
  }, [archive, current, loading, boundId, listed])

  // Read older per-stage chats for display only. They never enter the provider history or write queue.
  const linked = [...(relatedIds?.keys() ?? [])].filter((id) => summaries.has(id)).join(',')
  const [previous, setPrevious] = useState<{ key: string; chats: Chat[] }>()
  useEffect(() => {
    if (!archive || !linked || !open) return
    const request = new AbortController()
    void Promise.allSettled(linked.split(',').map((id) => archive.read(id, request.signal))).then(
      (results) => {
        if (request.signal.aborted) return
        if (results.some((r) => r.status === 'rejected')) report('Some earlier replies could not be loaded.')
        setPrevious({
          key: linked,
          chats: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
        })
      },
    )
    return () => request.abort()
  }, [archive, linked, open])
  const related = [...live, ...(previous?.key === linked ? previous.chats : [])].flatMap((row) => {
    const after = relatedIds?.get(row.id)
    if (after == null) return []
    // Old answers lacked sentAt. Position them after their worker without
    // modifying the stored record or fabricating a visible timestamp.
    return row.messages.map((m) => (m.sentAt == null ? { ...m, sentAt: after } : m))
  })

  async function remove(id: string) {
    await archive?.remove(id)
    queue.discard(id)
    archive?.saveDraft(id)
    setChats((all) => all.filter((c) => c.id !== id))
    setSaved((all) => all.filter((c) => c.id !== id))
    select('')
  }

  async function rename(title: string, titleRevision: number) {
    if (!chat || chat.renaming || chat.titleRevision !== titleRevision) return false
    setChats((all) => all.map((c) => (c.id === current ? { ...c, renaming: true } : c)))
    try {
      const result = archive
        ? await archive.rename(current, title, titleRevision)
        : { title, titleRevision: titleRevision + 1, stale: false }
      setChats((all) =>
        all.map((c) =>
          c.id === current && result.titleRevision > c.titleRevision
            ? { ...c, title: result.title, titleRevision: result.titleRevision }
            : c,
        ),
      )
      return !result.stale
    } finally {
      setChats((all) => all.map((c) => (c.id === current ? { ...c, renaming: false } : c)))
    }
  }

  const threads = [...live, ...summaries.values()]
  const status = agentStatus(threads, open ? current : undefined)
  const displayed = useRef('')
  useLayoutEffect(() => {
    displayed.current = open ? current : ''
  }, [open, current])
  useEffect(() => {
    if (!open || !chat?.unread) return
    const turn = chat.unreadTurn
    function acknowledge() {
      if (document.hidden || displayed.current !== current) return
      setChats((all) => markRead(all, current, turn))
      if (turn) {
        void archive?.markRead(current, turn).catch(() => report('Couldn’t mark this chat as read.'))
      }
    }
    acknowledge()
    document.addEventListener('visibilitychange', acknowledge)
    return () => document.removeEventListener('visibilitychange', acknowledge)
  }, [archive, current, chat?.unread, chat?.unreadTurn, open])

  const requests = useRef(new Map<string, AbortController>())
  useEffect(() => {
    const active = requests.current
    return () => {
      for (const controller of active.values()) controller.abort()
    }
  }, [])

  const queue = useTurnQueue(chats, current, (chat, turn) => void run(chat.id, chat.messages, turn))

  function submit(message: AgentMessage, options: Pick<TurnRequest, 'recompose'> & { fresh?: boolean } = {}) {
    const { fresh, recompose } = options
    const id = fresh ? crypto.randomUUID() : (boundId ?? chat?.id ?? crypto.randomUUID())
    const request = { message, ask: capture?.(fresh ? id : current, id) ?? ask, recompose }
    if (!fresh && (requests.current.has(id) || queue.items.length)) {
      queue.enqueue(id, request)
      return id
    }
    if (!boundId || fresh) select(id)
    void run(id, fresh ? [] : (chat?.messages ?? []), request)
    return id
  }

  async function run(id: string, previous: AgentMessage[], { message, ask }: TurnRequest) {
    const pending = !!ask && !!(message.text || message.files?.length) && message.reply === undefined
    const controller = new AbortController()
    const { signal } = controller
    if (pending) requests.current.set(id, controller)
    const turn = crypto.randomUUID()
    function save(value: AgentMessage, unread = false) {
      void archive
        ?.save(id, turn, value, unread)
        .catch(() => report('Couldn’t save this chat. It may be incomplete after reload.'))
    }
    const messages = [...previous, { ...message, pending }]
    setChats((all) => {
      const prior = all.find((c) => c.id === id)
      const initial = prior ?? { title: automaticTitle(messageTitle(message)), titleRevision: 0 }
      return [{ ...initial, id, messages }, ...all.filter((c) => c.id !== id)]
    })
    let entities: AgentMessage['entities']
    let answerSource: string | undefined
    // Only one request per chat, even if the user navigates or switches threads.
    function update(patch: Partial<AgentMessage>) {
      const unseen = displayed.current !== id || document.hidden
      const unread = unseen ? completion(patch, signal.aborted) : undefined
      const next = { ...message, entities, answerSource, ...patch }
      if (!patch.pending) save(next, !!unread)
      setChats((all) =>
        all.map((c) =>
          c.id !== id
            ? c
            : {
                ...c,
                ...(unread ? { unread, unreadTurn: turn } : {}),
                messages: [...previous, next],
              },
        ),
      )
    }
    const start = performance.now()
    let firstTokenMs: number | undefined
    let reply = ''
    let response: AgentMessage['response']

    try {
      // Filter summaries can contain private text. Persist only an equality key.
      if (archive && message.context?.viewKey) {
        const bytes = new TextEncoder().encode(message.context.viewKey)
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        message = {
          ...message,
          context: { ...message.context, viewKey: btoa(String.fromCharCode(...new Uint8Array(digest))) },
        }
      }
      save({ ...message, pending })
      if (!ask || !pending) return
      const history = followUps(
        previous,
        message.context,
        message.agentLabel,
        message.spanMcp,
        message.sources,
        message.skill,
      )
      const images = await chatImages(message.files?.filter(isImage) ?? [])
      const toolFiles = message.tools
        ? await chatFiles(
            previous,
            message.files?.filter((f) => !isImage(f)),
          )
        : undefined
      signal.throwIfAborted()
      for await (const token of ask({
        chatId: id,
        question:
          message.text ||
          (images
            ? 'Describe the attached screenshots.'
            : 'Summarize the attached text files. Do not modify them.'),
        skill: message.skill,
        sources: message.sources,
        quote: message.quote,
        images,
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
        onAnswerSource(value) {
          answerSource = value
        },
        onReplace(text) {
          if (signal.aborted) return
          reply = text
          update({ reply, response, pending: true })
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
        onActivity(activity, retry) {
          if (!signal.aborted) update({ activity, retry, reply, response, pending: true })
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
      queue.pause(id, true)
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
  return {
    threads,
    related,
    chat,
    current,
    loading,
    issue,
    rename,
    remove,
    status,
    select,
    submit,
    queue,
    stop: () => {
      queue.pause(current, true)
      requests.current.get(current)?.abort()
    },
  }
}
