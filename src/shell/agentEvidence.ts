import { agentContext, scopedRows, type AgentSource } from './agentContext.ts'
import { describe, pageFacts } from './agentFacts.ts'
import { readRoute } from './navigation.ts'
import { identifier } from '../editor/identifier.ts'
import { isOneOnOne } from '../domains/people/domain.ts'
import type { RecordItem } from '../workspace.ts'

function candidates(source: AgentSource) {
  const { page, item, items, today } = source
  const rows = scopedRows(source)
  if (item) {
    if (page.memberTab && page.memberTab !== 'overview') return rows
    return rows.filter(
      (r) => r.kind !== 'growth' && (!isOneOnOne(r) || item.kind === 'person' || item.kind === 'stakeholder'),
    )
  }
  if (page.key === 'home') {
    return [
      ...new Set([
        ...rows,
        ...items.filter(
          (r) =>
            r.kind === 'project' ||
            r.kind === 'objective' ||
            r.kind === 'person' ||
            r.pinned ||
            (r.kind === 'meeting' && r.start === today) ||
            r.focusDate === today,
        ),
      ]),
    ]
  }
  if (page.key === 'calendar') return [...rows, ...items.filter((r) => r.kind === 'issue' && r.focusDate)]
  return rows
}

function rank(rows: RecordItem[], question: string) {
  const terms = [...new Set(question.toLowerCase().match(/[\p{L}\d-]{3,}/gu))].slice(0, 20)
  return rows
    .map((row) => {
      const title = (identifier(row) + ' ' + row.title + ' ' + row.kind).toLowerCase()
      const score = terms.filter((term) => title.includes(term)).length
      return { row, score }
    })
    .sort((a, b) => b.score - a.score)
    .map(({ row }) => row)
}

// Project only the attached view, at send time. Never serialize the workspace or raw navigation state.
export function evidence(source: AgentSource, question: string, mentions: string[] = []) {
  const scope = agentContext(source)
  if (!scope) return
  const { page, today, item } = source
  const details = describe(source)
  const ids = new Set(mentions.slice(0, 4).map((href) => readRoute(href).id))
  const selected = source.items.filter(
    (r) => r.id !== item?.id && ids.has(r.id) && ['issue', 'project', 'person', 'document'].includes(r.kind),
  )
  const rows = [...new Set([...selected, ...rank(candidates(source), question)])]
  const records: ReturnType<typeof details>[] = []
  const context = {
    today,
    domain: page.group,
    page: page.label,
    selection: scope.title.slice(0, 280),
    currentRecord: item ? details(item, true) : undefined,
    summary: item ? undefined : pageFacts(source),
    totalCandidates: rows.length,
    records,
    partial: false,
  }
  let remaining = 10500 - JSON.stringify(context).length
  for (const row of rows.slice(0, 24)) {
    const entry = details(row)
    remaining -= JSON.stringify(entry).length + 1
    if (remaining < 0) break
    records.push(entry)
  }
  context.partial = records.length < rows.length
  return context
}
