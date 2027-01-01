import { CommandPalette, type Command } from '../design-system/primitives'
import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { recordGlyphs, workspaceGlyphs } from '../design-system/workspaceGlyphs'
import { navigationGlyphs } from './navigationGlyphs'
import { identifier } from '../editor/identifier'
import { Glyph } from '../Controls'
import { names, type RecordItem } from '../workspace'
import { recordKeywords } from '../collections/filters'
import { commandDestinations, type Page } from './navigation'
import { createKeys, projectKeys, inboxKeys, profileKeys, taskKeys, type CreateKind } from './shortcuts'

const navigationKeys: Partial<Record<string, readonly string[]>> = {
  projects: projectKeys,
  inbox: inboxKeys,
  profile: profileKeys,
}

type Props = {
  items: RecordItem[]
  close: () => void
  open: (r: RecordItem) => void
  preview?: (r: RecordItem) => void
  go: (s: string) => void
  create: (kind: CreateKind) => void
  quickTasks?: boolean
  recent?: string[]
  find?: () => void
  quick?: () => void
  destinations?: Pick<Page, 'key' | 'label' | 'icon'>[]
}

export function Search({
  items,
  close,
  open,
  preview = open,
  go,
  create,
  quickTasks,
  recent = [],
  find,
  quick,
  destinations = commandDestinations,
}: Props) {
  const actions: Command[] = (Object.keys(createKeys) as CreateKind[]).map((kind) => ({
    type: 'action',
    id: 'new-' + kind,
    group: kind === 'project' ? 'Projects' : kind === 'issue' ? 'Tasks' : 'Documents',
    icon: <TwoToneIcon {...recordGlyphs[kind]} size={16} />,
    label: 'Create new ' + names[kind] + '…',
    keywords: kind,
    shortcut: createKeys[kind],
    onSelect: () => create(kind),
  }))
  const navigation: Command[] = destinations.map((page) => {
    const glyph = navigationGlyphs[page.key]
    return {
      type: 'navigation',
      id: 'go-' + page.key,
      group: 'Navigation',
      icon: glyph ? <TwoToneIcon {...glyph} size={16} /> : <page.icon aria-hidden />,
      label: 'Go to ' + page.label,
      keywords: page.key,
      shortcut: navigationKeys[page.key],
      onSelect: () => go(page.key),
    }
  })
  if (find && quick)
    navigation.unshift(
      {
        type: 'navigation',
        id: 'workspace-search',
        group: 'Navigation',
        icon: <TwoToneIcon {...workspaceGlyphs.search} size={16} />,
        label: 'Search workspace',
        shortcut: ['/'],
        onSelect: find,
      },
      {
        type: 'navigation',
        id: 'quick-task',
        group: 'Navigation',
        icon: <TwoToneIcon {...workspaceGlyphs.tasks} size={16} />,
        label: 'Open task',
        keywords: 'issue',
        shortcut: taskKeys,
        onSelect: quick,
      },
    )
  const records: Command[] = items
    .filter((item) => !quickTasks || item.kind === 'issue')
    .map((item) => ({
      type: 'record',
      id: 'open-' + item.id,
      group: quickTasks ? (recent.includes(item.id) ? 'Recent tasks' : 'Tasks') : 'Records',
      icon: <Glyph item={item} />,
      label: item.title || 'Untitled',
      keywords: quickTasks
        ? [item.id, identifier(item), identifier(item).replaceAll('-', '')].join(' ')
        : [recordKeywords(item), identifier(item).replaceAll('-', ''), names[item.kind], item.kind].join(' '),
      caption: quickTasks ? identifier(item) : names[item.kind],
      onSelect: () => preview(item),
      onEnter: () => open(item),
    }))
  if (quickTasks) {
    const order = recent.map((id) => 'open-' + id)
    const rank = (entry: Command) => (entry.group === 'Recent tasks' ? order.indexOf(entry.id) : order.length)
    records.sort((a, b) => rank(a) - rank(b))
    return (
      <CommandPalette
        label="Open task"
        placeholder="Search tasks by title or ID…"
        commands={records}
        onClose={close}
      />
    )
  }
  return <CommandPalette commands={[...actions, ...navigation, ...records]} onClose={close} />
}
