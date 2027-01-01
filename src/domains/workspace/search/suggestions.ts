import { dateSuggestions } from './searchDates.ts'
import { names } from '../../../workspace.ts'
import { domains } from '../knowledgeMap.ts'
import { operators, priorities, searchTokens, states, types, type Operator } from './operators.ts'
import { fields, type Choice, type Filters } from './query.ts'

const hints: Record<Operator, string> = {
  type: 'Record type',
  is: 'State',
  assignee: 'Owner',
  person: 'Linked person',
  status: 'Workflow stage',
  project: 'Project',
  label: 'Label',
  priority: 'Priority',
  updated: 'Last updated',
  before: 'Updated before',
  after: 'Updated since',
  domain: 'Knowledge domain',
}

type Context = {
  choices: Choice[]
  filters: Filters
  today: string
  nodeTypes?: string[]
}
type Value = { label: string; value: string; hint?: string; alias?: string }
type Option = { label: string; hint: string; icon: Operator; insert: string; choice?: Choice }
export type Suggestions = {
  start: number
  end: number
  title: string
  mode: 'prefix' | 'operators' | 'values'
  options: Option[]
}

function quote(value: string) {
  return /[\s"\\]/u.test(value) ? '"' + value.replace(/["\\]/g, '\\$&') + '"' : value
}

function values(op: Operator, { choices, today, nodeTypes }: Context, used: string[]): Value[] {
  switch (op) {
    case 'type':
      return nodeTypes
        ? nodeTypes.map((label) => ({ label, value: label }))
        : types.map((kind) => ({ label: names[kind], value: names[kind], alias: kind }))
    case 'domain':
      return domains.map((label) => ({ label, value: label }))
    case 'is':
      return states
        .filter(
          (state) =>
            !used.includes('is:' + state) &&
            !(state === 'open' && used.includes('is:closed')) &&
            !(state === 'closed' && used.includes('is:open')),
        )
        .map((label) => ({ label, value: label }))
    case 'priority':
      return priorities.map((label) => ({ label, value: label.toLowerCase() }))
    case 'updated':
    case 'before':
    case 'after':
      return dateSuggestions(op, today, used)
    case 'status':
      return choices
        .filter((c) => c.field === 'status')
        .map(({ label }) => ({ label, value: label.toLowerCase().replaceAll(' ', '-') }))
    default: {
      const field = op === 'assignee' ? 'person' : op
      const records = choices.filter((c) => c.field === field)
      const labels = new Set<string>()
      const ambiguous = new Set<string>()
      if (op === 'assignee') {
        labels.add('me')
        labels.add('none')
      }
      for (const c of records) {
        const label = c.label.toLowerCase()
        if (labels.has(label)) ambiguous.add(label)
        labels.add(label)
      }
      const items = records.map(({ label, value }) => {
        const byId = !label.trim() || ambiguous.has(label.toLowerCase())
        return {
          label: label || value,
          value: byId ? value : label,
          alias: value,
          hint: byId ? value : undefined,
        }
      })
      return op === 'assignee'
        ? [
            { label: 'me', value: 'me', hint: 'My work' },
            { label: 'none', value: 'none', hint: 'Unassigned' },
            ...items,
          ]
        : items
    }
  }
}

// The parser and the picker must agree about where a quoted token ends.
// Replace only the token under the caret, even when editing earlier filters.
export function suggestions(raw: string, caret: number, ctx: Context): Suggestions | undefined {
  const tokens = [...searchTokens(raw)]
  const current = tokens.find((t) => t.index < caret && caret <= t.index + t[0].length)
  if (!current) return
  const start = current.index
  const end = start + current[0].length
  const prefix = current[0].slice(0, caret - start).toLowerCase()
  const used = tokens.filter((t) => t !== current).map((t) => t[0].toLowerCase())
  const allowed = operators
    .filter((op) => {
      if (ctx.nodeTypes) return op === 'domain' || op === 'type'
      if (op === 'domain') return false
      if (op === 'updated' && used.some((t) => /^(after|before):/.test(t))) return false
      if ((op === 'after' || op === 'before') && used.some((t) => t.startsWith('updated:'))) return false
      if (op in fields && ctx.filters[op as keyof Filters]) return false
      return true
    })
    .filter((op) => op === 'is' || !used.some((token) => token.startsWith(op + ':')))
  function menu(
    title: string,
    options: Option[],
    mode: Suggestions['mode'] = 'values',
  ): Suggestions | undefined {
    const fits = options.filter((o) => raw.length - (end - start) + o.insert.length <= 512).slice(0, 30)
    return fits.length ? { start, end, title, options: fits, mode } : undefined
  }
  if (!ctx.nodeTypes && /^@[^@"\s]*$/u.test(prefix)) {
    return menu(
      'Filter results',
      ctx.choices
        .filter((c) => c.label.toLowerCase().includes(prefix.slice(1)))
        .slice(0, 8)
        .map((choice) => ({
          choice,
          icon: choice.field,
          label: choice.label,
          hint: fields[choice.field],
          insert: '',
        })),
    )
  }
  if (/^:[a-z]*$|^[a-z]{2,}$/u.test(prefix)) {
    const explicit = prefix.startsWith(':')
    const match = explicit ? prefix.slice(1) : prefix
    return menu(
      explicit ? 'Search operators' : 'Search operators · Tab to complete',
      allowed
        .filter((op) => op.startsWith(match))
        .map((op) => ({
          label: op + ':',
          insert: op + ':',
          icon: op,
          hint: ctx.nodeTypes && op === 'type' ? 'Node type' : hints[op],
        })),
      explicit ? 'operators' : 'prefix',
    )
  }
  const op = allowed.find((name) => prefix.startsWith(name + ':'))
  if (!op) return
  const part = prefix.slice(op.length + 1)
  const term = part.replace(/^"|"$/g, '').replace(/\\(["\\])/g, '$1')
  const options = values(op, ctx, used)
  const visible = op === 'updated' && !term ? options.slice(0, 3) : options
  const matches = visible.flatMap((item) => {
    const terms = [item.label, item.value, item.alias ?? ''].map((s) => s.toLowerCase())
    const rank = terms.some((s) => s.startsWith(term)) ? 0 : terms.some((s) => s.includes(term)) ? 1 : 2
    return rank === 2 ? [] : [{ ...item, rank }]
  })
  if (caret === end && matches.some((m) => quote(m.value).toLowerCase() === part)) return
  return menu(
    ctx.nodeTypes && op === 'type' ? 'Node type' : hints[op],
    matches
      .sort((a, b) => a.rank - b.rank)
      .map((item) => ({
        icon: op,
        label: item.label,
        hint: item.hint ?? op + ':',
        insert: op + ':' + quote(item.value),
      })),
  )
}

export function complete(raw: string, menu: Suggestions, option: Option) {
  const before = raw.slice(0, menu.start)
  const after = raw.slice(menu.end)
  const head = option.choice ? before.trimEnd() : before + option.insert
  return { text: head + after, caret: head.length }
}
