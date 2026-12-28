import type { Scope } from '../domains/people/journeyScan.ts'

export const scanPrompt = 'Scan onboarding and offboarding'

// Keep unrelated requests (for example, "write an onboarding guide") in normal chat.
export function journeyCommand(text: string, page?: string): Scope | undefined {
  const query = text.toLowerCase().trim()
  if (/^(?:hiring status|create|draft|edit|write|update|change|delete|send)\b/.test(query)) return
  const onboarding = /\bonboarding\b/.test(query)
  const offboarding = /\boffboarding\b/.test(query)
  if (onboarding || offboarding) {
    if (!/\b(scan|overdue|blocked|blockers?|delayed|late|stuck|pending|status|past due)\b/.test(query)) return
    return onboarding && offboarding ? 'both' : onboarding ? 'onboarding' : 'offboarding'
  }
  if (page !== 'onboarding' && page !== 'offboarding') return
  if (
    /^(?:scan status|what(?:'s|’s| is) (?:overdue|blocked)(?: (?:or|and) (?:blocked|overdue))?)[?.!]*$/.test(
      query,
    )
  )
    return page
}
