import { useMemo } from 'react'
import { RichTextEditor, type RichTextProps } from '../design-system/Writing'
import { names, type RecordItem } from '../workspace'
import { writingTemplates } from './templates'
import { pages, routeFor } from '../shell/navigation'
import { readAgenda, meetingBody } from '../domains/people/meetingNotes'

export function supportsWriting(r: RecordItem) {
  return (
    r.kind === 'issue' ||
    r.kind === 'project' ||
    (r.kind === 'document' && r.category !== 'Project update') ||
    r.kind === 'report' ||
    r.kind === 'meeting' ||
    (r.kind === 'growth' && r.category === 'Feedback')
  )
}
type Props = Omit<RichTextProps, 'mentions' | 'templates' | 'value' | 'onChange'> & {
  item: RecordItem
  items: RecordItem[]
  onChange: (body: string) => void
}
export function projectMentions(items: RecordItem[], id: string) {
  return items
    .filter((r) => r.id !== id && ['person', 'project', 'issue', 'document'].includes(r.kind))
    .map((r) => ({ href: '#/' + routeFor(r, pages[0]), label: r.title, kind: names[r.kind] }))
}
export function Notes({ item, items, onChange, ...props }: Props) {
  const mentions = useMemo(() => projectMentions(items, item.id), [items, item.id])
  const { topics, notes } = item.kind === 'meeting' ? readAgenda(item.body) : { topics: [], notes: item.body }
  return (
    <RichTextEditor
      {...props}
      value={notes}
      onChange={(value) => onChange(meetingBody(topics, value))}
      mentions={mentions}
      templates={writingTemplates}
    />
  )
}
