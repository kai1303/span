import { z } from 'zod'
import { automaticTitle, messageTitle, validTitle, type AgentMessage } from '../design-system/corner/agent.ts'
import type { ChatHistory } from '../design-system/corner/chatStatus.ts'
import { triageRequest } from '../domains/factory/triageTranscript.ts'
import { intakeDetails } from '../domains/factory/intakeActivity.ts'
import { parseResponse } from '../design-system/replies/response.ts'

const unread = z.enum(['ready', 'failed'])
const titleRevision = z.number().int().nonnegative().default(0)
const summary = z.object({ id: z.uuid(), title: z.string(), titleRevision, unread: unread.optional() })
const metadata = z.object({ chatTitle: z.string().optional(), titleRevision })
const marker = z.object({ unread, unreadTurn: z.uuid() })
const selection = z.object({
  id: z.union([z.uuid(), z.literal('')]),
  mode: z.enum(['open', 'full', 'minimized']),
  context: z.boolean(),
})
const skill = z
  .object({ agent: z.string(), id: z.string().regex(/^[a-f0-9]{64}$/), name: z.string().max(128) })
  .optional()
const sources = z
  .array(z.object({ id: z.string(), title: z.string(), href: z.string().startsWith('#/') }))
  .max(4)
  .optional()
const draft = z.object({
  sendMode: z.string().optional(),
  replyTarget: z.string().max(80).optional(),
  skill,
  sources,
  text: z.string(),
  context: z.boolean(),
  quote: z.string().max(8000).optional(),
  parts: z
    .array(
      z.union([
        z.string(),
        z.object({
          id: z.string(),
          title: z.string(),
          href: z.string().startsWith('#/').optional(),
          mention: z.string().optional(),
          reference: z.enum(['ticket', 'github', 'repository']).optional(),
          detail: z.string().optional(),
        }),
      ]),
    )
    .optional(),
})
const activityTool = z
  .object({
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(128),
    status: z.enum(['completed', 'interrupted']),
    outcome: z.enum(['success', 'failed', 'declined']).optional(),
    details: z.unknown().optional(),
  })
  .transform(({ details, ...tool }) => {
    const snapshot = intakeDetails({ ...tool, details })
    return snapshot ? { ...tool, details: snapshot } : tool
  })

function publicCommentary(text: string) {
  return text
    .split('\n')
    .map((line) =>
      /-----begin |authorization:|password=|secret=|token=|api_key=|ghp_|github_pat_|sk-proj-|bearer /i.test(
        line,
      )
        ? '[sensitive line omitted]'
        : line,
    )
    .join('\n')
    .slice(0, 10000)
}

const saved = z.object({
  sentAt: z.number().int().nonnegative().optional(),
  skill,
  sources,
  quote: z.string().nullish(),
  text: z.string(),
  context: z
    .object({
      id: z.string(),
      title: z.string(),
      href: z.string().startsWith('#/').nullish(),
      viewKey: z.string().nullish(),
    })
    .nullish(),
  reply: z.string().nullish(),
  agentLabel: z.string().nullish(),
  answerSource: z.string().nullish(),
  tools: z.boolean(),
  spanMcp: z.boolean(),
  elapsedMs: z.number().nullish(),
  error: z.string().nullish(),
  pending: z.boolean(),
  response: z
    .object({
      activity: z.array(activityTool).max(100).optional(),
      messages: z.array(z.unknown()),
      components: z.array(z.unknown()),
      items: z.array(z.unknown()).nullish(),
    })
    .nullish(),
})

// Save only what the reader needs to display the answer. In particular, a
// restored conversation cannot execute an old proposal or reattach file copies.
export function savedTurn(message: AgentMessage) {
  const factory = /^#\/factory(?:\?|$)/.test(message.context?.href ?? '')
  const m = factory ? triageRequest(message) : message
  const { context, response } = m
  const messages = response?.messages
    .filter((item) => factory || item.phase !== 'commentary')
    .map((item) =>
      item.phase === 'commentary'
        ? { id: item.id, phase: item.phase, text: publicCommentary(item.text), status: 'complete' }
        : item,
    )
  // Store a display-only record. Tool arguments, raw output and approvals stay in the live turn.
  const activity = factory
    ? response?.tools.flatMap(({ id, name, status, outcome, details }) => {
        const parsed = activityTool.safeParse({
          id,
          name,
          status: status === 'completed' ? status : 'interrupted',
          outcome,
          details: m.spanMcp ? details : undefined,
        })
        return parsed.success ? [parsed.data] : []
      })
    : undefined
  const hasResult = !!messages?.length || !!response?.components.length || !!activity?.length
  return {
    text: messageTitle(m),
    sentAt: m.sentAt,
    skill: m.skill,
    sources: m.sources,
    quote: m.quote,
    context: context && {
      id: context.id,
      title: context.title,
      href: context.href,
      viewKey: context.viewKey,
    },
    agentLabel: m.agentLabel,
    answerSource: m.answerSource,
    spanMcp: m.spanMcp,
    tools: m.tools,
    pending: !!m.pending,
    error: m.error,
    elapsedMs: m.elapsedMs,
    reply: m.reply,
    response:
      hasResult && response
        ? {
            messages,
            components: response.components,
            activity,
            items: response.items?.filter(
              (item) => item.type !== 'tool' || activity?.some((tool) => tool.id === item.id),
            ),
          }
        : undefined,
  }
}

export function restoredTurn(input: unknown): AgentMessage {
  const m = saved.parse(input)
  const { context, response } = m
  return {
    text: m.text,
    sentAt: m.sentAt,
    skill: m.skill,
    sources: m.sources,
    quote: m.quote ?? undefined,
    parts: undefined,
    files: undefined,
    localContent: undefined,
    context: context
      ? { ...context, href: context.href ?? undefined, viewKey: context.viewKey ?? undefined }
      : undefined,
    agentLabel: m.agentLabel ?? undefined,
    answerSource: m.answerSource ?? undefined,
    spanMcp: m.spanMcp,
    tools: m.tools,
    reply: m.reply ?? undefined,
    error: m.pending ? 'Reply interrupted. Send a new message to try again.' : (m.error ?? undefined),
    elapsedMs: m.elapsedMs ?? undefined,
    response: response
      ? parseResponse({
          messages: response.messages,
          components: response.components,
          tools: response.activity?.map((tool) => ({ ...tool, arguments: '' })) ?? [],
          items: response.items ?? undefined,
        })
      : undefined,
  }
}

export function chatHistory(endpoint: string): ChatHistory {
  const base = endpoint + '/agent-chats'
  const storageKey = 'span.chat.' + endpoint
  function initial(): ChatHistory['initial'] {
    try {
      return selection.parse(JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'))
    } catch {
      return { id: '', mode: 'closed', context: true }
    }
  }

  let revision: string | null = null
  const saving = new Map<string, Promise<void>>()
  const writing = new Map<string, Promise<void>>()
  async function read(path: string, signal?: AbortSignal) {
    const response = await fetch(base + path, { cache: 'no-store', signal })
    if (!response.ok) throw Error('Unable to load chat history.')
    revision = response.headers.get('etag')
    return response.json()
  }
  async function commit(path: string, body?: string) {
    if (!revision) await read('')
    if (!revision) throw Error('Missing workspace revision.')
    const response = await fetch(base + path, {
      method: body ? 'PUT' : 'DELETE',
      headers: { 'If-Match': revision, 'Content-Type': 'application/json' },
      body,
      keepalive: !!body && new Blob([body]).size < 48000,
    })
    if (response.status === 412) revision = null
    return response.status
  }
  async function write(path: string, body?: string) {
    const status = await commit(path, body)
    if (status === 204 || (status === 412 && (await commit(path, body)) === 204)) return
    throw Error('Unable to save chat history.')
  }

  return {
    initial: initial(),
    draft(id) {
      try {
        return draft.parse(JSON.parse(sessionStorage.getItem(storageKey + '.draft.' + id) ?? 'null'))
      } catch {
        return undefined
      }
    },
    saveDraft(id, value) {
      const key = storageKey + '.draft.' + id
      try {
        if (value && (value.text || value.skill || value.sources?.length || value.quote))
          sessionStorage.setItem(key, JSON.stringify(draft.parse(value)))
        else sessionStorage.removeItem(key)
      } catch {
        // A blocked or full tab store must not prevent composing or sending.
      }
    },
    remember(id, context, mode) {
      try {
        if ((id || sessionStorage.getItem(storageKey + '.draft.')) && mode !== 'closed')
          sessionStorage.setItem(storageKey, JSON.stringify({ id, context, mode }))
        else sessionStorage.removeItem(storageKey)
      } catch {
        // The history menu still works when browser storage is unavailable.
      }
    },
    list: async (signal) => z.array(summary).parse(await read('', signal)),
    async read(id, signal) {
      const data = z
        .array(z.looseObject({ unreadTurn: z.uuid().optional() }))
        .min(1)
        .parse(await read('/' + id, signal))
      const unseen = data.find((row) => row.unreadTurn)
      const { chatTitle, titleRevision } = metadata.parse(data[0])
      const messages = data.map(restoredTurn)
      return {
        id,
        title: chatTitle ?? automaticTitle(messageTitle(messages[0])),
        titleRevision,
        messages,
        ...(unseen && marker.parse(unseen)),
      }
    },
    async rename(id, value, titleRevision) {
      const title = validTitle(value)
      if (!title) throw Error('Invalid chat title.')
      // The first turn creates the head. Never replay a rename with a fresh precondition.
      await writing.get(id)
      const status = await commit('/' + id + '/title', JSON.stringify({ title, titleRevision }))
      if (status === 204) return { title, titleRevision: titleRevision + 1 }
      if (status === 409) {
        const latest = z
          .array(summary)
          .parse(await read(''))
          .find((row) => row.id === id)
        if (latest) return { title: latest.title, titleRevision: latest.titleRevision, stale: true }
      }
      throw Error('Unable to rename chat.')
    },
    async save(id, key, message, unseen) {
      const body = JSON.stringify({ ...savedTurn(message), unread: unseen || undefined })
      const request = write('/' + id + '/turns/' + key, body)
      writing.set(id, request)
      if (unseen) saving.set(key, request)
      try {
        await request
      } finally {
        if (writing.get(id) === request) writing.delete(id)
        if (unseen) saving.delete(key)
      }
    },
    async markRead(id, turn) {
      // A quick restore can occur while the final turn is still being written.
      await saving.get(turn)
      await write('/' + id + '/read', JSON.stringify({ turn }))
    },
    remove: (id) => write('/' + id),
  }
}
