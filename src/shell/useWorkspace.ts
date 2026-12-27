import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecordItem, Workspace } from '../workspace'
import { taskRecords, type TaskPlan } from '../domains/workspace/taskPlan'
import { projectRecords, type ProjectPlan } from '../domains/delivery/projectPlan'
import {
  endpoint,
  example,
  createRecords,
  load,
  legacy,
  importRecords,
  persist,
  type Snapshot,
} from '../domains/workspace/repository'
import { sampleOperations } from '../domains/operations/sample'
import { validate } from '../domains/validate'

export function useWorkspace() {
  const updates = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    if (!('BroadcastChannel' in window)) return
    const channel = new BroadcastChannel(endpoint + '/task-updates')
    updates.current = channel
    return () => {
      updates.current = null
      channel.close()
    }
  }, [])
  const [snapshot, set] = useState<Snapshot>()
  const current = useRef<Snapshot | undefined>(undefined)
  const queue = useRef(Promise.resolve())
  const [old, offer] = useState<Workspace>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const accept = useCallback((next: Snapshot) => {
    if (current.current && next.revision < current.current.revision) return
    current.current = next
    set(next)
    fail('')
  }, [])
  const reload = useCallback(async () => {
    try {
      accept(await load())
      offer(legacy())
    } catch (error) {
      fail((error as Error).message)
    }
  }, [accept])
  useEffect(() => {
    void reload()
  }, [reload])

  // All mutations share the workspace ETag. Read the snapshot when each operation starts.
  const enqueue = useCallback((operation: (snapshot: Snapshot) => Promise<void>) => {
    const job = queue.current.then(async () => {
      if (!current.current) throw Error('Wait for the workspace to load.')
      wait(true)
      try {
        await operation(current.current)
      } catch (error) {
        if ((error as Error).message.includes('Reload')) fail((error as Error).message)
        throw error
      } finally {
        wait(false)
      }
    })
    queue.current = job.catch(() => {})
    return job
  }, [])
  async function migrate() {
    if (!old || busy) return
    try {
      await enqueue(async (saved) => {
        accept(await importRecords(saved, old))
        offer(undefined)
      })
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const refreshAfterSave = useCallback(
    async (confirmed?: Snapshot) => {
      try {
        accept(confirmed ?? (await load()))
      } catch {
        fail('Changes saved. Reload to see the latest records.')
      }
    },
    [accept],
  )
  const write = useCallback(
    (item: RecordItem, remove = false, patch?: Partial<RecordItem>) =>
      enqueue(async (saved) => {
        const previous = saved.data.items.find((row) => row.id === item.id)
        if (!previous && (patch || remove || item.updated)) throw Error('This record no longer exists.')
        if (!patch && previous && previous.updated !== item.updated)
          throw Error('This record changed. Reopen it to review the latest edits.')
        const row = patch && previous ? { ...previous, ...patch } : item
        if (!remove) validate(row, saved.data.items)
        const confirmed = await persist(saved, row, remove)
        if (row.kind === 'issue' && previous && row.watching !== false) updates.current?.postMessage(row.id)
        await refreshAfterSave(confirmed)
      }),
    [refreshAfterSave, enqueue],
  )
  const addProject = (plan: ProjectPlan) => addRecords((existing) => projectRecords(plan, existing))
  const addTask = (plan: TaskPlan) => addRecords((existing) => taskRecords(plan, existing))
  const addRecords = (prepare: (existing: RecordItem[]) => RecordItem[]) =>
    enqueue(async (saved) => {
      const rows = prepare(saved.data.items)
      if (rows.length === 1) return refreshAfterSave(await persist(saved, rows[0]))
      await createRecords(saved, rows)
      await refreshAfterSave()
    })
  const loadSamples = (today: string) =>
    addRecords((items) => {
      if (!example || items.some((r) => r.service)) throw Error('Use an empty example catalog.')
      return sampleOperations(today, items)
    })
  return { loadSamples, updates, addTask, addProject, snapshot, old, error, busy, migrate, reload, write }
}
