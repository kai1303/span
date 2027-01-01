import type { evidence } from './agentEvidence.ts'
import { replyLink } from '../design-system/replies/replyLink.ts'

type Context = NonNullable<ReturnType<typeof evidence>>
type Trace = Extract<NonNullable<Context['graphTrace']>, { path: unknown }>
type Reference = { href?: string; title?: string }

// The investigation uses a small Markdown subset. Only links reconstructed from this
// turn's evidence become clickable. Treat record text as plain text.
function plain(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_{}[\]()<>|~!&@]/g, '\\$&')
    .replace(/(https?|ftp):/gi, '$1\\:')
    .replace(/www\./gi, 'www\\.')
}
function link(title: string, href?: string) {
  return href && replyLink(href) && !/[\s()<>\\]/.test(href)
    ? '[' + plain(title) + '](' + href + ')'
    : plain(title)
}
const relation = (name: string) => plain(name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())

export function investigationReport(context: Context, trace: Trace, sources: Reference[] = []) {
  const investigation = trace.issueInvestigation!
  const refs = new Map<string, Set<string>>()
  const add = ({ href, title }: Reference) => {
    if (!href || !title || !replyLink(href)) return
    const titles = refs.get(href) ?? new Set<string>()
    titles.add(title)
    refs.set(href, titles)
  }
  for (const row of [context.currentRecord, ...context.records]) {
    if (
      row &&
      'href' in row &&
      typeof row.href === 'string' &&
      'title' in row &&
      typeof row.title === 'string'
    )
      add({ href: row.href, title: row.title })
  }
  for (const ref of [...sources, ...investigation.similarTitlesOnly]) add(ref)
  for (const quote of context.knowledge) add({ href: quote.url, title: quote.title })
  const steps = new Set<string>()
  const signals = new Set<string>()
  const checks = new Set<string>()
  const step = (from: string, description: string, to: string) =>
    steps.add('- ' + from + ' → ' + description + ' → ' + to)
  for (const edge of trace.path) {
    add(edge.from)
    add(edge.to)
    step(link(edge.from.title, edge.from.href), relation(edge.relation), link(edge.to.title, edge.to.href))
  }
  for (const op of investigation.operations) {
    add({ href: op.href, title: op.service })
    add({ href: op.leadHref, title: op.lead })
    add({ href: op.runbook, title: op.runbookTitle })
    if (op.incident?.title && op.service) {
      add(op.incident)
      step(link(op.incident.title, op.incident.href), 'affects', link(op.service, op.href))
    }
    for (const edge of op.dependencies ?? []) step(plain(edge.from ?? ''), 'depends on', plain(edge.to ?? ''))
    for (const incident of op.incidents ?? []) {
      add(incident)
      if (incident.title && incident.recordedDeploymentCause)
        step(link(incident.title, incident.href), 'recorded cause', plain(incident.recordedDeploymentCause))
    }
    if (op.lead && op.runbookTitle && op.runbook)
      step(link(op.lead, op.leadHref), 'matching runbook', link(op.runbookTitle, op.runbook))
    for (const s of op.signals ?? []) {
      add({ href: s.href, title: s.service })
      signals.add(
        '- ' +
          link(s.service ?? 'Service', s.href) +
          ' · ' +
          plain(s.source) +
          ' · ' +
          plain(op.environment) +
          ' — ' +
          plain(s.observation),
      )
    }
    for (const check of op.checks) checks.add('- ' + plain(check))
    if (op.runbook && op.runbookTitle) checks.add('- Review ' + link(op.runbookTitle, op.runbook))
  }

  let limited = false
  function observe(event: {
    investigationLimited?: boolean
    investigationReferences?: Reference[]
    tool?: { name?: string; status?: string; outcome?: string }
  }) {
    if (event.investigationLimited) limited = true
    if (
      event.tool?.status !== 'completed' ||
      event.tool.outcome !== 'success' ||
      !['span_search', 'span_get_record'].includes(event.tool.name ?? '')
    )
      return
    for (const ref of event.investigationReferences ?? []) {
      if (typeof ref?.href === 'string' && ref.href.startsWith('#/') && typeof ref.title === 'string')
        add(ref)
    }
  }

  function finish(answer: string, interruption?: string) {
    let invalid = 0
    const inline = (line: string) => {
      let text = '',
        offset = 0
      for (const [whole, label, href] of line.matchAll(/\[([^\]\n]{1,500})\]\(([^\s()]+)\)/g)) {
        const index = line.indexOf(whole, offset)
        text += plain(line.slice(offset, index)) + ' '
        if (refs.get(href)?.has(label)) text += link(label, href)
        else {
          invalid++
          text += plain(label) + ' (unverified)'
        }
        offset = index + whole.length
      }
      const rest = plain(line.slice(offset))
      return (text + (rest && !/^[.,;:?]|^\\!/.test(rest) ? ' ' : '') + rest).trim()
    }
    const content = answer
      .trim()
      .split('\n')
      .map((raw) => {
        const line = raw.trim().replace(/\*\*([^*]+)\*\*|`([^`]+)`/g, '$1$2')
        const prefix = /^(#{1,4}|[-*]|\d+\.)\s+/.exec(line)
        return (prefix?.[0] ?? '') + inline(line.slice(prefix?.[0].length ?? 0))
      })
      .join('\n')
    const sections: string[] = []
    if (interruption || !content) {
      sections.push(
        '## Partial investigation',
        interruption ?? 'No model findings were returned. Review the attached evidence.',
      )
    } else if (limited)
      sections.push('**Lookup budget reached.** This report uses the evidence already retrieved.')
    if (content) sections.push(/^#/.test(content) ? content : '## Findings\n\n' + content)
    if (invalid)
      sections.push(
        '**' +
          invalid +
          ' unverified citation' +
          (invalid === 1 ? '' : 's') +
          ' removed.** Check the associated claims.',
      )
    if (signals.size) sections.push('## Observed signals', [...signals].join('\n'))
    if (interruption || !content)
      sections.push(
        '## Next checks',
        checks.size
          ? [...checks].join('\n')
          : 'Confirm the symptoms and attach the relevant service or incident before rerunning.',
      )
    sections.push(
      '## Evidence paths',
      [
        trace.example ? 'Example workspace' : undefined,
        steps.size + (steps.size === 1 ? ' connection' : ' connections'),
        context.partial ? 'Partial coverage' : undefined,
      ]
        .filter(Boolean)
        .join(' · '),
    )
    if (steps.size) sections.push([...steps].join('\n'))
    else sections.push('No verified connections were found for this issue.')
    return sections.join('\n\n')
  }
  return { observe, finish }
}
