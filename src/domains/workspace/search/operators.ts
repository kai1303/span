import { dateKey } from '../../../design-system/dates.ts'
import { boundary, midnight, updatedRange } from './searchDates.ts'
import { domains } from '../knowledgeMap.ts'
import { kinds, names, type Kind, type RecordItem } from '../../../workspace.ts'
import { hasWorkflow } from '../../../collections/filters.ts'
import type { Choice, Field, Filters } from './query.ts'

export type Criteria = Partial<Filters> & {
  kind?: Kind
  assignee?: string
  priority?: string
  flags?: string[]
  before?: number
  after?: number
  domain?: string
  branch?: string
  nodeType?: string
}
export const types = kinds.filter((k) => k !== 'position' && k !== 'candidate')
export const operators = [
  'type',
  'is',
  'assignee',
  'person',
  'status',
  'project',
  'label',
  'priority',
  'updated',
  'before',
  'after',
  'domain',
] as const
export type Operator = (typeof operators)[number]
export const states = ['open', 'closed', 'pinned', 'unassigned']
export const priorities = ['Urgent', 'High', 'Medium', 'Low']

function lookup(choices: Choice[], field: Field, value: string) {
  const list = choices.filter((c) => c.field === field)
  const id = list.find((c) => c.value === value)
  if (id) return id.value
  const folded = value.toLowerCase()
  const exact = list.filter((c) => [c.label.toLowerCase(), c.value.toLowerCase()].includes(folded))
  const matches = exact.length ? exact : list.filter((c) => c.label.toLowerCase().startsWith(folded + ' '))
  if (matches.length !== 1)
    throw Error(
      matches.length
        ? 'Several matches for ' + value + '. Use the full name or ID.'
        : 'Unknown ' + field + ' “' + value + '”.',
    )
  return matches[0].value
}

export function searchTokens(raw: string) {
  return raw.replace(/[“”]/g, '"').matchAll(/(?:[^\s"]+|"(?:\\.|[^"\\])*(?:"|$))+/gu)
}

// Keep quoted search phrases intact, including operator-looking text inside them.
export function parseSearch(
  raw: string,
  choices: Choice[],
  manual: Filters,
  me: string,
  knowledge = false,
  today = dateKey(new Date()),
) {
  const filters: Criteria = knowledge ? {} : { ...manual }
  const text: string[] = []
  const seen = new Set<string>()
  const flags = new Set<string>()
  let error = ''
  try {
    for (const [token] of searchTokens(raw)) {
      if (token.startsWith(':') && operators.some((op) => op.startsWith(token.slice(1).toLowerCase())))
        throw Error('Choose a search operator or remove the colon.')
      const colon = token.indexOf(':')
      const name = token.slice(0, colon).toLowerCase()
      if (colon <= 0 || !operators.some((op) => op === name)) {
        text.push(token)
        continue
      }
      const arg = token.slice(colon + 1)
      if (arg.startsWith('"') && (!arg.endsWith('"') || arg.length === 1))
        throw Error('Close the quotes for ' + name + '.')
      const value = (arg.startsWith('"') ? arg.slice(1, -1).replace(/\\(["\\])/g, '$1') : arg).trim()
      const lower = value.toLowerCase()
      if (!value) throw Error('Enter a value for ' + name + '.')
      if (seen.has(name) && name !== 'is') throw Error('Use ' + name + ' only once.')
      seen.add(name)
      if (knowledge) {
        if (name === 'type') filters.nodeType = lower
        else if (name === 'domain') {
          filters.domain = domains.find((d) => d.toLowerCase() === lower)
          if (!filters.domain) throw Error('Unknown Knowledge domain “' + value + '”.')
        } else throw Error('Switch to All to use ' + name + '.')
        continue
      }
      if (name === 'type') {
        const kind = types.find(
          (k) => k === lower || names[k] === lower || k + 's' === lower || names[k] + 's' === lower,
        )
        if (!kind) throw Error('Unknown record type “' + value + '”.')
        filters.kind = kind
      } else if (name === 'is') {
        if (!states.includes(lower)) throw Error('Use is:open, is:closed, is:pinned or is:unassigned.')
        flags.add(lower)
      } else if (name === 'updated') {
        if (seen.has('before') || seen.has('after'))
          throw Error('Use updated on its own or combine after and before.')
        const range = updatedRange(value, today)
        if (!range)
          throw Error('Use a period like updated:7d, updated:this-week or a date in YYYY-MM-DD format.')
        filters.after = midnight(range.start)
        filters.before = midnight(range.end)
      } else if (name === 'before' || name === 'after') {
        if (seen.has('updated')) throw Error('Use updated on its own or combine after and before.')
        const day = boundary(value, today)
        if (!day) throw Error('Use a valid date such as today, 7d or YYYY-MM-DD for ' + name + '.')
        filters[name] = midnight(day)
      } else if (name === 'assignee') {
        if (lower === 'me' && !me) flags.add('personal')
        else if (lower === 'none') flags.add('unassigned')
        else if (lower === 'me') {
          if (!choices.some((c) => c.field === 'person' && c.value === me))
            throw Error('Choose your identity again in Search operators.')
          filters.assignee = me
        } else filters.assignee = lookup(choices, 'person', value)
      } else if (name === 'priority') {
        filters.priority = priorities.find((p) => p.toLowerCase() === lower)
        if (!filters.priority) throw Error('Use priority:urgent, high, medium or low.')
      } else if (name === 'domain') {
        throw Error('Switch to Knowledge to use domain.')
      } else {
        const field = name as Field
        const resolved = lookup(choices, field, name === 'status' ? value.replaceAll('-', ' ') : value)
        if (manual[field] && manual[field] !== resolved)
          throw Error('Remove the conflicting ' + name + ' filter.')
        filters[field] = resolved
      }
    }
    if (flags.has('open') && flags.has('closed')) throw Error('Choose either open or closed.')
    if (flags.size) filters.flags = [...flags]
    if (filters.after !== undefined && filters.before !== undefined && filters.before <= filters.after)
      throw Error('The before date must be later than the after date.')
  } catch (e) {
    error = (e as Error).message
  }
  return { text: text.join(' '), filters, error, hasOperators: seen.size > 0 }
}

export function matchesOperators(row: RecordItem, filters: Criteria) {
  if (filters.kind && row.kind !== filters.kind) return false
  if (filters.assignee && row.owner !== filters.assignee) return false
  if (filters.priority && row.priority !== filters.priority) return false
  if (filters.before !== undefined && row.updated >= filters.before) return false
  if (filters.after !== undefined && row.updated < filters.after) return false
  return (
    !filters.flags ||
    filters.flags.every((flag) => {
      if (flag === 'pinned') return row.pinned
      if (flag === 'personal') return row.kind === 'issue' && !row.team && !row.owner
      if (flag === 'unassigned')
        return (
          !row.owner &&
          [
            'project',
            'issue',
            'risk',
            'decision',
            'commitment',
            'strategy',
            'objective',
            'service',
            'incident',
            'deployment',
          ].includes(row.kind)
        )
      if (row.kind === 'incident') return (row.incident?.resolvedAt != null) === (flag === 'closed')
      return hasWorkflow(row.kind) && ['Completed', 'Canceled'].includes(row.status) === (flag === 'closed')
    })
  )
}
