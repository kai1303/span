export type CommandEntry = {
  id: string
  label: string
  group: string
  keywords?: string
  type: 'action' | 'navigation' | 'record'
}

// Keep the supplied group order when browsing. Searching combines matching
// actions, then destinations, then records with title matches above body hits.
export function commandResults<T extends CommandEntry>(entries: readonly T[], query: string) {
  const term = query.trim().toLowerCase()
  const words = term.split(/\s+/)
  const groups = new Map<string, T[]>()
  const bodyMatches: T[] = []
  const resultsTitle = 'Quick results for "' + query.trim() + '"'
  function append(group: string, entry: T) {
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(entry)
  }
  for (const entry of entries) {
    if (!term) {
      append(entry.group, entry)
      continue
    }
    const title = entry.label.toLowerCase()
    const titleHit = words.every((word) => title.includes(word))
    if (!titleHit) {
      const text = title + ' ' + (entry.keywords ?? '').toLowerCase()
      if (!words.every((word) => text.includes(word))) continue
      if (entry.type === 'record') {
        bodyMatches.push(entry)
        continue
      }
    }
    append(entry.type === 'record' ? resultsTitle : entry.type === 'action' ? '' : entry.group, entry)
  }
  // Keep an exact record name ahead of longer matches (e.g. Button vs SaveButton).
  groups
    .get(resultsTitle)
    ?.sort((a, b) => Number(b.label.toLowerCase() === term) - Number(a.label.toLowerCase() === term))
  for (const item of bodyMatches) append(resultsTitle, item)
  return Array.from(groups).flatMap(([heading, entries]) =>
    entries.map((entry, i) => ({ entry, heading: i === 0 ? heading : '' })),
  )
}
