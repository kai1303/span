import { z } from 'zod'
import type { AgentMessage } from '../design-system/corner/agent.ts'
import { reportable } from '../domains/insights/privacy.ts'
import { hasWorkflow } from '../collections/filters.ts'
import { stages, type RecordItem } from '../workspace.ts'

const update = z.strictObject({
  workspace: z.enum(['example', 'personal', 'ic-example', 'ic']),
  revision: z.int().nonnegative(),
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  patch: z.strictObject({
    title: z.string().trim().min(1).max(500).optional(),
    status: z.enum(stages).optional(),
    priority: z.enum(['Urgent', 'High', 'Medium', 'Low']).optional(),
    target: z.union([z.iso.date(), z.literal('')]).optional(),
  }),
})

const recordUpdate = update.extend({
  kind: z.enum([
    'project',
    'document',
    'link',
    'meeting',
    'risk',
    'stakeholder',
    'decision',
    'commitment',
    'objective',
    'strategy',
    'budget',
    'metric',
    'service',
    'deployment',
    'incident',
  ]),
  patch: update.shape.patch.omit({ priority: true }),
})

const labels = { title: 'Title', status: 'Status', priority: 'Priority', target: 'Due date' }
type Field = keyof typeof labels

export function replyUpdate(message: AgentMessage, items: RecordItem[], workspace: string) {
  if (!message.spanMcp || message.pending || message.error || message.elapsedMs == null) return
  const { recordProposal, updateProposal } = message.response ?? {}
  if (!recordProposal && !updateProposal) return
  const result = recordProposal ? recordUpdate.safeParse(recordProposal) : update.safeParse(updateProposal)
  if (!result.success || result.data.workspace !== workspace) return
  const { id, revision } = result.data
  const patch: z.infer<typeof update>['patch'] = result.data.patch
  const expected = 'kind' in result.data ? result.data.kind : 'issue'
  const task = reportable(items).find((row) => row.id === id && row.kind === expected)
  if (!task || !Object.keys(patch).length) return
  if (!hasWorkflow(task.kind) && Object.keys(patch).some((k) => k !== 'title')) return
  const changes = (Object.keys(labels) as Field[]).flatMap((key) => {
    const next = patch[key]
    if (next === undefined || task[key] === next) return []
    return [{ label: labels[key], before: task[key] || 'None', after: next || 'None' }]
  })
  if (
    task.kind === 'issue' &&
    task.focusDate &&
    (patch.status === 'Completed' || patch.status === 'Canceled')
  )
    changes.push({ label: 'Focus time', before: task.focusDate + ' ' + task.focusTime, after: 'Removed' })
  return { task, revision, patch, changes }
}

export type TaskUpdate = NonNullable<ReturnType<typeof replyUpdate>>
