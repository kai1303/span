import type { AgentEntity } from '../design-system/replies/AgentEntityCard'
import { parseDay } from '../design-system/dates.ts'
import { recordGlyphs } from '../design-system/workspaceGlyphs.ts'
import { kinds, names } from '../workspace.ts'

type Fact = Record<string, unknown>
function asText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

// Only use the projected records of this turn. Do not look up unseen IDs in the workspace.
export function agentCards(context?: { currentRecord?: Fact; records: Fact[]; today: string }) {
  const cards = new Map<string, AgentEntity>()
  if (!context) return cards
  for (const fact of [context.currentRecord, ...context.records]) {
    if (!fact) continue
    const href = asText(fact.href)
    if (!/^#\/[\w-]+\/[\w-]+$/.test(href) || href.startsWith('#/hiring/') || cards.has(href)) continue
    const type = asText(fact.type)
    const code = asText(fact.code)
    const title = asText(fact.title) || code
    if (!type || !title) continue
    const status = asText(fact.status) || asText(fact.outcome) || asText(fact.severity) || asText(fact.health)
    const tone =
      status === 'Completed' || status === 'On track'
        ? 'positive'
        : status === 'In Progress'
          ? 'accent'
          : status === 'At risk' || status === 'Blocked'
            ? 'warning'
            : 'neutral'
    const due = asText(fact.due)
    const day = due || asText(fact.start)
    const date = /^\d{4}-\d{2}-\d{2}$/.test(day)
      ? parseDay(day).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: day.slice(0, 4) !== context.today.slice(0, 4) ? 'numeric' : undefined,
        })
      : ''
    const fields: [string, string][] = [
      ['Role', asText(fact.role)],
      ['Owner', asText(fact.owner)],
      due
        ? ['Due', due === context.today ? 'Today' : date]
        : ['Start', [date, asText(fact.time)].filter(Boolean).join(' ')],
      ['Priority', asText(fact.priority)],
      ['Environment', asText(fact.environment)],
      ['Project', asText(fact.project)],
      ['Service', asText(fact.service)],
    ]
    const kind = kinds.find((key) => names[key] === type)
    const avatar = kind === 'person' || kind === 'stakeholder'
    const label = type[0].toUpperCase() + type.slice(1)
    cards.set(href, {
      href,
      title,
      glyph: kind && recordGlyphs[kind],
      avatar,
      label: !avatar && code ? label + ' · ' + code : label,
      fields: fields.filter(([, value]) => value).slice(0, 3),
      status,
      tone,
    })
  }
  return cards
}
