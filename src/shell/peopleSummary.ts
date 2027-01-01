import type { RecordItem } from '../workspace.ts'
import { hiringCounts } from '../domains/hiring/queries.ts'
import { scanJourneys } from '../domains/people/journeyScan.ts'

// Only aggregate hiring counts cross into the directory.
export function peopleSummary(
  records: RecordItem[],
  items: RecordItem[],
  today: string,
  hires: ReadonlySet<string>,
) {
  const hiring = hiringCounts(records, today)
  const counts = { hiring: hiring.active, onboarding: 0, offboarding: 0 }
  const attention = { hiring: hiring.due, onboarding: 0, offboarding: 0 }
  for (const { kind, findings } of scanJourneys(items, today, 'both', hires).journeys) {
    counts[kind]++
    if (findings.length) attention[kind]++
  }
  return { counts, attention }
}
