import { outputs } from './outputs.ts'
import { z } from 'zod'
import { id, parseComponent, type AgentComponent } from './components.ts'

// Transient stream metadata. Keep the deadline across chat switches, never in saved replies.
export type RetryNotice = { until: number; attempt: number; limit: number }

const text = z.string().max(100000)
export const message = z.object({
  id,
  text,
  status: z.enum(['streaming', 'complete']),
  phase: z.enum(['commentary', 'final_answer']).optional(),
})
export const tool = z.object({
  id,
  name: id,
  arguments: text,
  result: text.optional(),
  details: z.unknown().optional(),
  status: z.enum(['calling', 'running', 'completed', 'interrupted']),
  outcome: z.string().max(40).optional(),
  mcp_logo_host: z.string().max(200).optional(),
})
const item = z.object({ id, type: z.enum(['tool', 'message', 'component']) })
const response = z.object({
  messages: z.array(message).max(30),
  tools: z.array(tool).max(100),
  components: z.array(z.unknown()).max(30),
  items: z.array(item).max(160).optional(),
  step: z.string().max(240).optional(),
  activity: z.enum(['working', 'thinking', 'responding', 'using_tools', 'retrying']).optional(),
  outputs: outputs.optional(),
  context_usage: z
    .object({ used: z.number().int().nonnegative(), window: z.number().int().positive() })
    .nullish(),
  metadata: z.object({ next_input: z.string().max(240) }).optional(),
})
// Presentation hints are supplied after parsing. They never come from a tool payload.
export type AgentTool = z.infer<typeof tool> & {
  groupTitle?: string
  repetitions?: number
  runningCommand?: string
}
export type AgentText = z.infer<typeof message>
export type AgentResponse = Omit<z.infer<typeof response>, 'components' | 'tools'> & {
  tools: AgentTool[]
  compactActivity?: boolean
  progressLabel?: string
  components: AgentComponent[]
  deferred?: boolean
  factoryReview?: unknown
  factorySession?: string
  proposal?: unknown
  updateProposal?: unknown
  recordProposal?: unknown
}
type Block =
  | { type: 'message'; message: AgentText }
  | { type: 'component'; component: AgentComponent }
  | { type: 'tools'; tools: AgentTool[] }

export function parseResponse(value: unknown): AgentResponse {
  const parsed = response.parse(value)
  const result = { ...parsed, components: parsed.components.map(parseComponent) }
  for (const list of [result.messages, result.tools, result.components]) {
    if (new Set(list.map((m) => m.id)).size !== list.length) throw Error('Duplicate response item')
  }
  return result
}

export function responseBlocks(response: AgentResponse, section: 'live' | 'activity' | 'answer' = 'live') {
  const tools = new Map(response.tools.map((t) => [t.id, t]))
  const messages = new Map(response.messages.map((t) => [t.id, t]))
  const components = new Map(response.components.map((t) => [t.id, t]))
  const order = response.items ?? [
    ...response.tools.map((t) => ({ type: 'tool', id: t.id })),
    ...response.messages.map((t) => ({ type: 'message', id: t.id })),
  ]
  const blocks: Block[] = []
  for (const { type, id } of order) {
    if (type === 'message') {
      const message = messages.get(id)
      if (message) blocks.push({ type: 'message', message })
      messages.delete(id)
    } else if (type === 'component') {
      const component = components.get(id)
      if (component) blocks.push({ type: 'component', component })
      components.delete(id)
    } else {
      const tool = tools.get(id)
      if (!tool) continue
      tools.delete(id)
      const previous = blocks.at(-1)
      if (previous?.type === 'tools' && previous.tools[0].groupTitle === tool.groupTitle)
        previous.tools.push(tool)
      else blocks.push({ type: 'tools', tools: [tool] })
    }
  }
  for (const component of components.values()) blocks.push({ type: 'component', component })
  if (section === 'live') return blocks
  return blocks.filter((block) => {
    if (block.type === 'message' && block.message.phase === 'commentary')
      return section === 'activity' && !!block.message.text.trim()
    return (block.type === 'tools') === (section === 'activity')
  })
}
