export const createKeys = {
  project: ['N', 'then', 'P'],
  issue: ['C'],
  document: ['N', 'then', 'D'],
} as const
export type CreateKind = keyof typeof createKeys

export function menuKeys() {
  return [/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl', 'K']
}

export const projectKeys = ['G', 'then', 'P'] as const
export const inboxKeys = ['G', 'then', 'I'] as const
export const profileKeys = ['G', 'then', 'M'] as const
export const taskKeys = ['O', 'then', 'I'] as const
const shortcuts = {
  workspaceSearch: ['/'],
  quickTask: taskKeys,
  ...createKeys,
  projects: projectKeys,
  inbox: inboxKeys,
  profile: profileKeys,
}
type Action = keyof typeof shortcuts
const actions = Object.keys(shortcuts) as Action[]

export function isCreateAction(action: Action): action is CreateKind {
  return Object.hasOwn(createKeys, action)
}

export function createShortcutReader() {
  let prefix: { key: string; until: number } | undefined
  return (
    event: Pick<
      KeyboardEvent,
      'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'repeat' | 'timeStamp'
    >,
    blocked: boolean,
  ) => {
    const pending = prefix && event.timeStamp <= prefix.until ? prefix.key : undefined
    prefix = undefined
    if (blocked || event.repeat || event.altKey || event.shiftKey) return
    const key = event.key.toUpperCase()
    if (event.ctrlKey || event.metaKey) return key === 'K' ? 'search' : undefined
    if (actions.some((action) => shortcuts[action].length > 1 && shortcuts[action][0] === key)) {
      prefix = { key, until: event.timeStamp + 1200 }
      return
    }
    return actions.find((action) => {
      const keys = shortcuts[action]
      return keys.at(-1) === key && (keys.length === 1 || pending === keys[0])
    })
  }
}

export function shortcutBlocked(e: KeyboardEvent) {
  return (
    e.defaultPrevented ||
    e.isComposing ||
    !!document.querySelector(
      'dialog:modal, :popover-open:not([inert], [role=tooltip], [aria-modal=false])',
    ) ||
    (e.target instanceof HTMLElement &&
      !!e.target.closest('dialog,input,select,textarea,[contenteditable],[role=menu],[popover]'))
  )
}
