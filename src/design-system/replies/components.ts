import { z } from 'zod'
import { parseAgentChartBlock } from './chart.ts'

export const id = z.string().trim().min(1).max(128)
const title = z.string().trim().min(1).max(200)
const base = { id, title }
const body = z.string().max(8000)
const columns = z.array(title.max(100)).min(1).max(10)
const cell = z.string().max(1000)
const passage = z.string().min(1).max(16000)
const entityHref = z
  .string()
  .max(180)
  .regex(/^#\/[\w-]+\/[\w-]+$/)
const component = z
  .discriminatedUnion('type', [
    z.strictObject({ id, type: z.literal('entity'), href: entityHref }),
    z.strictObject({
      id,
      type: z.literal('entities'),
      hrefs: z
        .array(entityHref)
        .min(1)
        .max(10)
        .refine((links) => new Set(links).size === links.length),
    }),
    z.strictObject({ ...base, type: z.literal('card'), body }),
    z.strictObject({
      ...base,
      type: z.literal('alert'),
      level: z.enum(['warning', 'error']),
      body: body.optional(),
    }),
    z.strictObject({ ...base, type: z.literal('document_edit'), original: passage, replacement: passage }),
    z.strictObject({
      ...base,
      type: z.literal('carousel'),
      cards: z
        .array(z.strictObject({ ...base, body }))
        .min(1)
        .max(10),
    }),
    z.strictObject({
      ...base,
      type: z.literal('table'),
      columns,
      rows: z.array(z.array(cell).max(10)).max(100),
    }),
    z.strictObject({
      ...base,
      type: z.literal('data_table'),
      columns,
      rows: z.array(z.array(z.union([cell, z.number()])).max(10)).max(100),
    }),
  ])
  .refine((v) => !('rows' in v) || v.rows.every((row) => row.length === v.columns.length))
  .refine((v) => v.type !== 'carousel' || new Set(v.cards.map((c) => c.id)).size === v.cards.length)

export function parseComponent(input: unknown) {
  if (input && typeof input === 'object' && 'type' in input && input.type === 'client_defined_widget')
    return parseAgentChartBlock(input)
  return component.parse(input)
}

export type AgentComponent = ReturnType<typeof parseComponent>
export type DataTableBlock = Extract<AgentComponent, { type: 'data_table' }>
export type DocumentEdit = Extract<AgentComponent, { type: 'document_edit' }>

export function fencedComponent(code: string) {
  if (code.length > 48000) return
  try {
    const value = JSON.parse(code)
    return parseComponent({ id: 'inline', ...value })
  } catch {
    return
  }
}
