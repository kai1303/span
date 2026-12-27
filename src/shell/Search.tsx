import { CommandPalette, CommandIcon, type Command } from '../design-system/primitives'
import { Glyph } from '../Controls'
import { names, type RecordItem } from '../workspace'
import { recordKeywords } from '../collections/filters'
import { commandDestinations, type Page } from './navigation'
import { createKeys, projectKeys, type CreateKind } from './shortcuts'

type Props = {
  items: RecordItem[]
  close: () => void
  open: (r: RecordItem) => void
  preview?: (r: RecordItem) => void
  go: (s: string) => void
  create: (kind: CreateKind) => void
  destinations?: Pick<Page, 'key' | 'label' | 'icon'>[]
}

export function Search({
  items,
  close,
  open,
  preview = open,
  go,
  create,
  destinations = commandDestinations,
}: Props) {
  const actions: Command[] = (Object.keys(createKeys) as CreateKind[]).map((kind) => ({
    type: 'action',
    id: 'new-' + kind,
    group: kind === 'project' ? 'Projects' : kind === 'issue' ? 'Tasks' : 'Documents',
    icon: <CommandIcon name={kind} />,
    label: 'Create new ' + names[kind] + '…',
    keywords: kind,
    shortcut: createKeys[kind],
    onSelect: () => create(kind),
  }))
  const navigation: Command[] = destinations.map((page) => ({
    type: 'navigation',
    id: 'go-' + page.key,
    group: 'Navigation',
    icon: <page.icon />,
    label: 'Go to ' + page.label,
    keywords: page.key,
    shortcut: page.key === 'projects' ? projectKeys : undefined,
    onSelect: () => go(page.key),
  }))
  const records: Command[] = items.map((item) => ({
    type: 'record',
    id: 'open-' + item.id,
    group: 'Records',
    icon: <Glyph item={item} />,
    label: item.title || 'Untitled',
    keywords: [recordKeywords(item), names[item.kind], item.kind].join(' '),
    caption: names[item.kind],
    onSelect: () => preview(item),
    onEnter: () => open(item),
  }))
  return <CommandPalette commands={[...actions, ...navigation, ...records]} onClose={close} />
}
