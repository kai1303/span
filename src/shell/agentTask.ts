import { z } from 'zod'
import type { AgentMessage } from '../design-system/corner/agent.ts'
import type { RecordItem } from '../workspace.ts'

const draft = z
  .object({
    title: z.string().trim().min(1).max(500),
    body: z.string().max(8000),
    projectId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .optional(),
    target: z.iso.date().optional(),
    status: z.literal('Backlog'),
  })
  .strict()

export type TaskPreset = z.infer<typeof draft>

// Only the MCP transport can propose fields. Never interpret a model's reply as a command.
export function replyTask(message: AgentMessage, items: RecordItem[]): TaskPreset | undefined {
  if (!message.spanMcp || message.pending || message.error || message.elapsedMs == null) return
  const parsed = draft.safeParse(message.response?.proposal)
  if (!parsed.success) return
  const task = parsed.data
  if (task.projectId && !items.some((r) => r.kind === 'project' && r.id === task.projectId)) return
  return { ...task, body: task.body.replace(/<(?=[a-zA-Z!/?])/g, '&lt;') }
}
