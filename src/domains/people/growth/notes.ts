import type { RecordItem } from '../../../workspace.ts'
export const careerFields = ['Current level', 'Career aspirations', 'Skills to develop']
export const reviewFields = [
  'Achievements and impact',
  'Strengths',
  'Development areas',
  'Promotion readiness',
  'Supporting evidence',
  'Next steps',
]

// Only interpret the complete heading sequence produced by this editor.
// Retain custom or older documents as free-form notes.
export function sections(body: string, headings: string[]) {
  let rest = body
  const fields: Record<string, string> = {}
  for (const heading of [...headings].reverse()) {
    const split = '\n\n## ' + heading + '\n'
    const pos = rest.lastIndexOf(split)
    if (pos < 0) return { notes: body, fields: {} as Record<string, string> }
    fields[heading] = rest.slice(pos + split.length)
    rest = rest.slice(0, pos)
  }
  return { notes: rest, fields }
}
export function documentBody(notes: string, fields: Record<string, string>, headings: string[]) {
  if (!headings.some((h) => fields[h])) return notes
  return notes + headings.map((h) => '\n\n## ' + h + '\n' + (fields[h] ?? '')).join('')
}

const pages: Record<string, string> = {
  service: 'services',
  project: 'projects',
  meeting: 'one-on-ones',
  issue: 'tasks',
  commitment: 'commitments',
  delegation: 'delegation',
  growth: 'growth',
}
export function evidenceLabel(item: RecordItem) {
  if (item.kind !== 'meeting') return item.title
  return [item.title, item.start, item.time].filter(Boolean).join(' · ')
}

export function evidenceLine(item: RecordItem) {
  const title = evidenceLabel(item).replace(/[\[\]\r\n]/g, ' ')
  return '- [' + title + '](#/' + pages[item.kind] + '/' + encodeURIComponent(item.id) + ')'
}
