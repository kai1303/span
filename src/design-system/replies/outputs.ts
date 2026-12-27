import { z } from 'zod'
import { parseComponent } from './components.ts'
import { replyLink } from './replyLink.ts'

const label = z.string().trim().min(1).max(200)
const url = z
  .string()
  .max(2048)
  .refine((value) => !!replyLink(value))
const link = z.object({ label, url })
const content = z.string().max(32000)
const view = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('blocks'),
    name: label,
    key: label,
    blocks: z
      .array(z.unknown())
      .max(20)
      .transform((list) => list.map(parseComponent)),
  }),
  z.object({ type: z.enum(['html', 'canvas']), name: label, key: label, content }),
])
export const outputs = z.object({
  context: z
    .object({
      repository: z.object({ label, url: url.optional() }).optional(),
      base_branch: label.optional(),
      head_branch: label.optional(),
      pull_request: link.optional(),
    })
    .optional(),
  actions: z.array(link).max(20).optional(),
  preview: z
    .object({
      state: z.enum(['ready', 'starting', 'stopped']),
      label,
      url: url.optional(),
      document: content.optional(),
    })
    .optional(),
  folder: z.string().max(2048).optional(),
  files: z
    .array(z.object({ path: z.string().min(1).max(500), content, language: label.optional() }))
    .max(20)
    .default([]),
  changes: z
    .array(
      z.object({
        path: z.string().min(1).max(500),
        patch: z.string().max(140000),
        kind: z.enum(['added', 'modified', 'deleted']).optional(),
      }),
    )
    .max(40)
    .default([]),
  views: z.array(view).max(20).optional(),
})
export type Outputs = z.infer<typeof outputs>
