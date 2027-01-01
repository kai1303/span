import { z } from 'zod'
import type { AgentTool } from '../../design-system/replies/response.ts'
import { checks, designVersion, labels, type Run } from './model.ts'
import { taskReview } from './taskReview.ts'

const label = z.string().refine((s) => !!s.trim() && [...s].length <= 160 && !/\p{Cc}/u.test(s))
const ticket = z.strictObject({ id: label, title: label })
const repository = label.refine(
  (s) =>
    !/[\\:]/.test(s) && s.split('/').length <= 2 && s.split('/').every((p) => p && p !== '.' && p !== '..'),
)
const count = z.uint32()
const discovery = z
  .strictObject({
    kind: z.literal('discovery'),
    total: count,
    tickets: z.array(ticket).max(3),
    repositoryCount: count,
    repositories: z.array(repository).max(3),
  })
  .refine((row) => row.tickets.length <= row.total && row.repositories.length <= row.repositoryCount)
const specification = z.strictObject({
  kind: z.literal('specification'),
  ticket,
  repository,
  position: count.positive().optional(),
})
const inspection = z
  .strictObject({
    kind: z.literal('inspection'),
    repository,
    entry: label.refine((s) => !/[\\/:]/.test(s) && s !== '..'),
    commit: z.string().regex(/^[a-f0-9]{8}$/i),
    directory: z.boolean(),
    count,
    shortened: z.boolean(),
  })
  .refine((row) => row.entry !== '.' || row.directory)
const target = z
  .strictObject({ ticket, repository, revision: count.positive(), designVersion: count.optional() })
  .refine(
    ({ revision, designVersion }) =>
      designVersion === undefined || (designVersion <= revision && (designVersion > 0 || !revision)),
  )
const session = z.strictObject({
  target: target.safeExtend({ revision: count }),
  stage: z.enum(Object.keys(labels) as (keyof typeof labels)[]),
  tasksReady: z.boolean(),
  openQuestions: z.boolean(),
})
const sessions = z.union([
  z.strictObject({ kind: z.literal('session'), session }),
  z
    .strictObject({ kind: z.literal('sessions'), sessions: z.array(session).max(3), total: count })
    .refine((row) => row.sessions.length <= row.total),
])
const issue = z.strictObject({
  kind: z.literal('issue'),
  reason: z.enum([
    'changed',
    'declined',
    'missing',
    'unavailable',
    'unknown',
    'noSession',
    'noCheckout',
    'sourceDisabled',
    'sourceMissing',
    'originalChat',
    'questions',
    'alreadyPrepared',
    'reviewTasks',
  ]),
})

const schemas = {
  factory_discover_context: discovery,
  factory_inspect_repository: inspection,
  factory_get_session: sessions,
  factory_generate_spec: specification,
  factory_revise_spec: z.strictObject({ kind: z.literal('revision'), target }),
  factory_generate_tasks: z.strictObject({ kind: z.literal('tasks'), target }),
  factory_start_coding: z.strictObject({
    kind: z.literal('coding'),
    target,
    check: z.enum(Object.keys(checks) as (keyof typeof checks)[]),
  }),
}
export type FactoryToolName = keyof typeof schemas
export function isFactoryTool(name: string): name is FactoryToolName {
  return Object.hasOwn(schemas, name)
}

// Unknown or stale payloads degrade to the original tool status without dropping the turn.
export function intakeDetails({
  name,
  status,
  outcome,
  details,
}: Pick<AgentTool, 'name' | 'status' | 'outcome' | 'details'>) {
  if (status !== 'completed' || !details || !isFactoryTool(name)) return
  if (outcome === 'failed' || outcome === 'declined') return issue.safeParse(details).data
  if (outcome === 'success') return schemas[name].safeParse(details).data
}

export type IntakeDetails = NonNullable<ReturnType<typeof intakeDetails>>

// Only a matched worker reply can supply completion. Keep this out of the saved tool payload.
const linkedDraft = specification.extend({
  kind: z.literal('linked'),
  ready: z.boolean(),
  summary: z.boolean().optional(),
  revision: count.positive(),
  files: z.array(z.enum(['research', 'spec', 'plan', 'tasks', 'analysis'])).max(5),
  taskCount: count.optional(),
})
export type LinkedDraft = z.infer<typeof linkedDraft>
export const draftLink = Symbol('validated draft')
export type IntakeTool = AgentTool & { [draftLink]?: LinkedDraft }

export function linkDraft(
  tool: AgentTool,
  run: Run,
  revision: number,
  ready: boolean,
  origin?: string,
): IntakeTool {
  const initial = tool.name === 'factory_generate_spec'
  const tasks = tool.name === 'factory_generate_tasks'
  if (!initial && !tasks && tool.name !== 'factory_revise_spec') return tool
  if (tool.status !== 'completed' || tool.outcome !== 'success' || initial !== (revision === 1)) return tool
  const details = intakeDetails(tool)
  const saved =
    details?.kind === 'specification'
      ? details
      : details?.kind === 'tasks' || details?.kind === 'revision'
        ? details.target
        : undefined
  if (saved && (saved.ticket.id !== run.task || ('revision' in saved && saved.revision !== revision - 1)))
    return tool
  const current = ready ? run.specKit?.revisions[revision - 1] : undefined
  const documents = current?.summary ? undefined : current?.documents
  const previous = run.specKit?.revisions[revision - 2]
  const prior = previous?.summary ? undefined : previous?.documents
  const files = (['research', 'spec', 'plan', 'tasks', 'analysis'] as const).filter(
    (name) => documents && (documents[name] ?? '') !== (prior?.[name] ?? ''),
  )
  const version = run.specKit ? designVersion(run.specKit, revision) : revision
  const linked = linkedDraft.safeParse({
    kind: 'linked',
    ticket: saved?.ticket ?? {
      id: run.task,
      title: [...(run.specKit?.request?.title || run.title)].slice(0, 160).join(''),
    },
    repository: saved?.repository ?? origin ?? run.path.split('/').at(-1),
    ...(details?.kind === 'specification' && details.position ? { position: details.position } : {}),
    ready,
    ...(current?.summary ? { summary: true } : {}),
    revision: ready ? version : tasks ? version : version + 1,
    files,
    ...(documents?.tasks ? { taskCount: taskReview(documents).count } : {}),
  })
  return linked.success ? { ...tool, [draftLink]: linked.data } : tool
}
