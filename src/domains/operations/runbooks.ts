import type { RecordItem } from '../../workspace.ts'
import type { Incident } from './domain.ts'
import { reportable } from '../insights/privacy.ts'

export type Environment = Incident['environment']
export type Procedure = {
  id: string
  title: string
  service: string
  environment: Environment
  symptoms: string[]
  diagnostics: string[]
  recovery: string[]
  verification: string[]
  updated: number
}

// Only explicitly designated documents can contribute instructions. Preserve step order and conditions.
export function runbooks(items: RecordItem[]) {
  const visible = reportable(items)
  const ids = new Set(visible.filter((r) => r.service).map((r) => r.id))
  const books: Procedure[] = []
  for (const row of visible) {
    if (row.kind !== 'document' || !/^runbook\s*[:·-]/i.test(row.title) || row.body.length > 64000) continue
    const lines = row.body
      .replace(/\r/g, '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    const field = (key: string) => {
      const values = lines.filter((x) => x.toLowerCase().startsWith(key + ':'))
      return values.length === 1 ? values[0].slice(key.length + 1).trim() : ''
    }
    const service = field('service')
    const environment = field('environment')
    if (
      !ids.has(service) ||
      (environment !== 'Production' && environment !== 'Staging' && environment !== 'Development')
    )
      continue
    const book: Procedure = {
      id: row.id,
      title: row.title,
      service,
      environment,
      symptoms: [],
      diagnostics: [],
      recovery: [],
      verification: [],
      updated: row.updated,
    }
    let section: string[] | undefined
    let fenced = false
    let incomplete = false
    for (const line of lines) {
      if (/^(```|~~~)/.test(line)) {
        if (section) incomplete = true
        fenced = !fenced
        continue
      }
      if (fenced) continue
      if (line.startsWith('#')) {
        const h = line.replace(/^#+\s*/, '').toLowerCase()
        section =
          h === 'symptoms' || h === 'diagnostics' || h === 'recovery' || h === 'verification'
            ? book[h]
            : undefined
      } else if (section) section.push(line.replace(/^(?:[-*]|\d+[.)])\s+/, ''))
    }
    if (!incomplete && !fenced && book.symptoms.length && book.recovery.length && book.verification.length)
      books.push(book)
  }
  return books
}

// Local concept expansion for common incident vocabulary, including camel-case alert names.
function concepts(value: string) {
  const groups = [
    ['latency', 'slow', 'slowdown', 'timeout', 'timeouts', 'p99', 'p95'],
    ['oom', 'oomkilled', 'memory', 'oomkill'],
    ['unavailable', 'availability', 'down', 'unreachable', 'outage'],
    ['replicas', 'replica', 'pods', 'pod'],
    ['connection', 'connections', 'pool'],
    ['exhausted', 'exhaustion', 'saturated', 'saturation'],
    ['error', 'errors', '5xx', 'failures'],
    ['disk', 'volume', 'storage'],
  ]
  const tokens =
    value
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  return new Set(
    tokens
      .filter(
        (w) =>
          w.length >= 3 &&
          ![
            'the',
            'and',
            'for',
            'with',
            'high',
            'above',
            'alert',
            'service',
            'production',
            'api',
            'available',
          ].includes(w),
      )
      .map((w) => groups.find((g) => g.includes(w))?.[0] ?? w),
  )
}

export function matchRunbook(
  books: Procedure[],
  service: string,
  environment: Environment,
  symptoms: string[],
) {
  const observed = concepts(symptoms.join(' '))
  const candidates = books
    .filter((b) => b.service === service && b.environment === environment)
    .map((book) => {
      const expected = concepts(book.symptoms.join(' '))
      const matches = [...expected].filter((word) => observed.has(word))
      const score = matches.length / Math.max(1, expected.size)
      return { book, matches, score }
    })
    .filter((m) => m.matches.length && (m.score === 1 || (m.matches.length >= 2 && m.score >= 0.6)))
    .sort((a, b) => b.score - a.score || b.matches.length - a.matches.length)
  const [first, second] = candidates
  if (!first || (second && first.score === second.score && first.matches.length === second.matches.length))
    return
  return first
}

export function runbookSteps(book: Procedure) {
  return [
    ['Check', book.diagnostics],
    ['Proposed recovery', book.recovery],
    ['Verify', book.verification],
  ] as const
}
