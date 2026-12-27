import type { RecordItem } from '../workspace.ts'

type Patch = Partial<RecordItem>
type Entry = {
  item: RecordItem
  patch: Patch
  timer?: ReturnType<typeof setTimeout>
  saving?: Promise<void>
  error?: string
}

function hasTitle({ item, patch }: Entry) {
  return (patch.title ?? item.title).trim().length > 0
}

// Keep unfinished changes outside the detail component so Back cannot lose an edit.
export class Drafts {
  private entries = new Map<string, Entry>()
  private save: (item: RecordItem, patch: Patch) => Promise<void>
  private notify: () => void

  constructor(save: Drafts['save'], notify: () => void) {
    this.save = save
    this.notify = notify
  }

  get pending() {
    return this.entries.size > 0
  }
  get failed() {
    return [...this.entries.values()].find((entry) => entry.error)
  }

  forRecord(item: RecordItem) {
    const entry = this.entries.get(item.id)
    return {
      item: entry ? { ...item, ...entry.patch } : item,
      savedTitle: item.title,
      persisting: !!entry?.saving,
      saving: !!entry && !entry.error,
      error: entry?.error,
      update: (patch: Patch) => this.update(item, patch),
      finish: () => this.flush(item.id),
      commit: () => this.flush(item.id, true),
      discard: () => {
        const current = this.entries.get(item.id)
        if (!current || current.saving) return
        clearTimeout(current.timer)
        this.entries.delete(item.id)
        this.notify()
      },
    }
  }

  private update(item: RecordItem, patch: Patch) {
    const entry: Entry = this.entries.get(item.id) ?? { item, patch: {} }
    clearTimeout(entry.timer)
    entry.patch = { ...entry.patch, ...patch }
    entry.error = undefined
    // A blank title is normal mid-rename. Blur and navigation still validate it via flush.
    if (hasTitle(entry)) entry.timer = setTimeout(() => void this.flush(item.id), 450)
    this.entries.set(item.id, entry)
    this.notify()
  }

  async flush(id: string, retry = false): Promise<boolean> {
    const entry = this.entries.get(id)
    if (!entry) return true
    clearTimeout(entry.timer)
    // Blur fires before a Discard click. Only an explicit commit may retry a failed draft.
    if (entry.error && !retry) return false
    if (!hasTitle(entry)) {
      entry.error = 'Enter a title.'
      this.notify()
      return false
    }
    if (!entry.saving) {
      entry.error = undefined
      entry.saving = this.drain(entry).finally(() => {
        entry.saving = undefined
        this.notify()
      })
      this.notify()
    }
    await entry.saving
    return !entry.error && hasTitle(entry)
  }

  private async drain(entry: Entry) {
    while (hasTitle(entry)) {
      clearTimeout(entry.timer)
      const patch = entry.patch
      try {
        await this.save(entry.item, patch)
      } catch (error) {
        if (patch !== entry.patch) continue
        entry.error = (error as Error).message
        return
      }
      if (patch === entry.patch) {
        this.entries.delete(entry.item.id)
        return
      }
    }
  }
}
export type Draft = ReturnType<Drafts['forRecord']>
