import type { Config } from './automation.ts'

export type WorkflowHistory = {
  past: Config[]
  present: Config
  future: Config[]
  group?: symbol
}
export type DraftChange = Partial<Config> | 'undo' | 'redo'

export function startHistory(present: Config): WorkflowHistory {
  return { past: [], present, future: [] }
}

// A group represents one gesture, such as all pointer moves between press and release.
export function revise(history: WorkflowHistory, change: DraftChange, group?: symbol): WorkflowHistory {
  const { past, present, future } = history
  if (change === 'undo') {
    const previous = past.at(-1)
    return previous ? { past: past.slice(0, -1), present: previous, future: [present, ...future] } : history
  }
  if (change === 'redo') {
    const next = future[0]
    return next ? { past: [...past, present], present: next, future: future.slice(1) } : history
  }
  const next = { ...present, ...change }
  const serialized = JSON.stringify(next)
  if (serialized === JSON.stringify(present)) return history
  if (group && history.group === group) {
    if (serialized === JSON.stringify(past.at(-1)))
      return { past: past.slice(0, -1), present: past.at(-1)!, future: [] }
    return { past, present: next, future: [], group }
  }
  return { past: [...past.slice(-49), present], present: next, future: [], group }
}
