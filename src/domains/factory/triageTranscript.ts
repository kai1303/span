import type { AgentMessage, FollowUpReply } from '../../design-system/corner/agent.ts'
import { intakeProgress } from './intakeProgress.ts'
import type { AgentTool, AgentResponse } from '../../design-system/replies/response.ts'
import type { Run } from './model.ts'
import { linkDraft } from './intakeActivity.ts'

const guidance = new Set(['AGENTS.md', 'RULES.md', '.specify/memory/constitution.md'])

function optionalGuidance(tool: AgentTool): AgentTool {
  if (tool.status !== 'completed' || tool.outcome !== 'failed') return tool
  try {
    const path = JSON.parse(tool.arguments)?.path
    if (typeof path !== 'string') return tool
    const location = path.replace(/^\.\//, '')
    const optional =
      (tool.name === 'read_file' && guidance.has(location)) ||
      (tool.name === 'list_files' && location === '.specify/memory')
    if (optional && JSON.parse(tool.result ?? '')?.error === 'This source path is unavailable.')
      return { ...tool, outcome: 'optional_unavailable' }
  } catch {
    // An unknown error is still a failure.
  }
  return tool
}

// Only fold identical successful inspections within the same step. Preserve
// different results, errors and the original transcript for later inspection.
export function triageActivity(response: AgentResponse, events?: Record<string, unknown>[]): AgentResponse {
  const { groups } = intakeProgress(events)
  const seen = new Map<string, AgentTool>()
  const tools: AgentTool[] = []
  const context = !events && response.tools.some((t) => t.name === 'factory_inspect_repository')
  const planning = !events && response.tools.some((t) => generation.has(t.name))
  for (const raw of response.tools) {
    const tool = optionalGuidance(raw)
    const source = ['list_files', 'read_file', 'factory_inspect_repository'].includes(tool.name)
    const groupTitle =
      groups.get(tool.id) ??
      (events && source
        ? tool.name === 'list_files'
          ? 'Project folders'
          : 'Project files'
        : context
          ? 'Ticket and repository'
          : planning
            ? 'Planning request'
            : undefined)
    const row = groupTitle ? { ...tool, groupTitle } : tool
    if (source && groupTitle && tool.status === 'completed' && tool.outcome === 'success') {
      const key = JSON.stringify([groupTitle, tool.name, tool.arguments, tool.result, tool.details])
      const previous = seen.get(key)
      if (previous) {
        previous.repetitions = (previous.repetitions ?? 1) + 1
        continue
      }
      seen.set(key, row)
    }
    tools.push(row)
  }
  return { ...response, compactActivity: true, tools }
}

export function intakeMessage(message: AgentMessage): AgentMessage {
  return message.response ? { ...message, response: triageActivity(message.response) } : message
}

// Each validated worker reply commits one revision. Older runs can predate recorded chat replies.
export function triageRevisions(run: Run) {
  const results = (run.turns ?? []).filter(
    (turn) => turn.role === 'intake' && turn.triageReply && turn.elapsedMs != null && turn.output,
  )
  const offset = (run.specKit?.revisions.length ?? 0) - results.length
  return results.map((turn, index) => ({ turn, revision: offset + index + 1 }))
}

const generation = new Set(['factory_generate_spec', 'factory_revise_spec', 'factory_generate_tasks'])

// A successful tool call queues work. Its chat answer is never the validated result.
export function triageRequest(message: AgentMessage): AgentMessage {
  const response = message.response
  if (
    !response?.tools.some(
      (t) => generation.has(t.name) && t.status === 'completed' && t.outcome === 'success',
    )
  )
    return message
  const messages = response.messages.filter((m) => m.phase === 'commentary')
  return {
    ...message,
    reply: undefined,
    response: {
      deferred: true,
      compactActivity: true,
      factorySession: response.factorySession,
      tools: response.tools,
      messages,
      components: [],
      items: response.items?.filter(
        (item) => item.type === 'tool' || (item.type === 'message' && messages.some((m) => m.id === item.id)),
      ),
    },
  }
}

function order(response: AgentResponse) {
  return (
    response.items ?? [
      ...response.tools.map(({ id }) => ({ type: 'tool' as const, id })),
      ...response.messages.map(({ id }) => ({ type: 'message' as const, id })),
    ]
  )
}

// Tool IDs are scoped to a Codex turn. Preserve both activity streams in one disclosure.
function withWorker(request: AgentMessage, result: FollowUpReply, run?: Run, origin?: string): AgentMessage {
  const first = request.response!
  const last = result.response
  const revision =
    run &&
    (result.pending
      ? (run.specKit?.revisions.length ?? 0) + 1
      : triageRevisions(run).find(({ turn }) => turn.started === result.at - result.elapsedMs)?.revision)
  const tools =
    run && revision && revision > 0
      ? first.tools.map((tool) => linkDraft(tool, run, revision, !result.pending, origin))
      : first.tools
  const worker = <T extends { id: string }>(item: T) => ({ ...item, id: result.id + ':' + item.id })
  return {
    ...request,
    pending: !!result.pending,
    reply: result.pending ? undefined : result.reply,
    footer: result.footer,
    elapsedMs: result.pending ? undefined : result.at - request.sentAt!,
    response: {
      ...first,
      deferred: !!result.pending,
      progressLabel: last.progressLabel,
      tools: [...tools, ...last.tools.map(worker)],
      messages: [...first.messages, ...last.messages.map(worker)],
      items: [...order(first), ...order(last).map(worker)],
    },
  }
}

export function triageTranscript(
  messages: AgentMessage[],
  results: FollowUpReply[],
  run?: Run,
  origin?: string,
) {
  const followUps = [...results]
  const turns = messages.map((original, index) => {
    const request = triageRequest(original)
    if (request === original || request.sentAt == null) return request
    // A later question can arrive before the worker finishes. Its start time identifies
    // the generating request. Manual revisions remain standalone replies with their own changes.
    const sent = request.sentAt
    const next = messages[index + 1]?.sentAt ?? Infinity
    const match = followUps.findIndex((result) => {
      const started = result.at - result.elapsedMs
      return started >= sent && started < next
    })
    if (match < 0) return request
    return withWorker(request, followUps.splice(match, 1)[0], run, origin)
  })
  return { messages: turns, followUps }
}
