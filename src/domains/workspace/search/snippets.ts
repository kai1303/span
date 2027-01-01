export type Passage = [number, number]
const limit = 168

function clip(line: string, anchor: number) {
  if (line.length <= limit) return line
  let start = Math.max(0, Math.min(anchor - 42, line.length - limit))
  if (start > 0) {
    const space = line.indexOf(' ', start)
    if (space >= 0 && space < anchor) start = space + 1
    if (/[\uDC00-\uDFFF]/.test(line[start])) start--
  }
  let end = Math.min(start + limit, line.length)
  if (end < line.length) {
    const space = line.lastIndexOf(' ', end)
    if (space > end - 24) end = space
    if (/[\uD800-\uDBFF]/.test(line[end - 1])) end--
  }
  return (start ? '…' : '') + line.slice(start, end).trim() + (end < line.length ? '…' : '')
}

// Score a short window inside one paragraph. A single common word near the
// beginning should not bury a later occurrence of the complete query.
export function snippet(fields: string[], terms: string[], passage?: Passage) {
  const words = [...new Set(terms.filter(Boolean))]
  if (!words.length) return
  const phrase = terms.join(' ')
  let best: { line: string; anchor: number; score: number } | undefined
  for (const field of fields) {
    for (const raw of field.split(/[\r\n]+/)) {
      const line = raw.trim().replace(/\s+/g, ' ')
      const lower = line.toLowerCase()
      const exact = lower.indexOf(phrase)
      if (exact >= 0) return clip(line, exact)
      // Consider overlapping windows anchored at each term, even in a long
      // paragraph. Skip repeated occurrences within the same short stretch.
      for (const word of words) {
        for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + 48)) {
          const start = Math.max(0, at - 42)
          const window = lower.slice(start, start + limit)
          let count = 0,
            first = limit,
            last = 0
          for (const term of words) {
            const pos = window.indexOf(term)
            if (pos < 0) continue
            count++
            first = Math.min(first, pos)
            last = Math.max(last, pos + term.length)
          }
          const score = count * limit - (last - first)
          if (!best || score > best.score) best = { line, anchor: at, score }
        }
      }
    }
  }
  if (passage && (!best || best.score < (words.length - 1) * limit)) {
    const text = fields.join('\n')
    const [start, end] = passage
    if (start >= 0 && start < end && end <= text.length) {
      const section = text.slice(start, end).trim().replace(/\s+/g, ' ')
      if (section) return clip(section, Math.floor(section.length / 2))
    }
  }
  if (best) return clip(best.line, best.anchor)
}
