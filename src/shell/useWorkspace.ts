import { sampleDelivery } from '../domains/workspace/sampleDelivery'
import { estimateVersion } from '../domains/delivery/calibration'
import { simulate, type Scenario, type Dependency } from '../domains/delivery/simulation'
import { visibleKnowledge } from '../domains/workspace/knowledgeMap'
import { calibrationFor } from '../domains/workspace/home/briefingInputs'
import { dateKey } from '../design-system/dates'
import {
  compareEntries,
  operation,
  type Choice,
  type Comparison,
  type Operation,
} from '../domains/workspace/recommendationActions'
import { recommend, followupKey, followupId, type Observation } from '../domains/workspace/recommendations'
import { verifyRecommendation } from '../domains/workspace/verifyRecommendation'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { NotificationReads, RecordItem, Workspace } from '../workspace'
import { taskRecords, type TaskPlan } from '../domains/workspace/taskPlan'
import { projectRecords, type ProjectPlan } from '../domains/delivery/projectPlan'
import {
  endpoint,
  example,
  createRecords,
  applyOperation,
  rejectSuggestion,
  applyScenario,
  undoOperation,
  load,
  legacy,
  importRecords,
  persist,
  persistImpact,
  saveNotificationReads,
  type Snapshot,
} from '../domains/workspace/repository'
import { sampleHiring } from '../domains/hiring/sample'
import { isHiring } from '../domains/hiring/model'
import { sampleDelegations } from '../domains/workspace/sample'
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
        updates.current?.postMessage(null)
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
    (item: RecordItem, remove = false, patch?: Partial<RecordItem>, expectedRevision?: number) =>
      enqueue(async (saved) => {
        if (expectedRevision !== undefined && saved.revision !== expectedRevision)
          throw Error('Workspace changed. Ask for a fresh preview.')
        const previous = saved.data.items.find((row) => row.id === item.id)
        if (!previous && (patch || remove || item.updated)) throw Error('This record no longer exists.')
        if (!patch && previous && previous.updated !== item.updated)
          throw Error('This record changed. Reopen it to review the latest edits.')
        const row = patch && previous ? { ...previous, ...patch } : item
        if (!remove) validate(row, saved.data.items)
        const confirmed = await persist(saved, row, remove)
        const watched = row.kind === 'issue' && previous && row.watching !== false
        updates.current?.postMessage(watched ? row.id : null)
        await refreshAfterSave(confirmed)
      }),
    [refreshAfterSave, enqueue],
  )
  const writeImpact: import('../domains/workspace/impact/model').WriteImpact = (row, method, revision) =>
    enqueue(async (saved) => {
      if (saved.revision !== revision) throw Error('Workspace changed. Reopen this entry before saving.')
      accept(await persistImpact(saved, row, method))
      updates.current?.postMessage(null)
    })
  const saveNotifications = (reads: NotificationReads) =>
    enqueue(async (saved) => {
      const confirmed = await saveNotificationReads(saved, reads)
      accept(confirmed)
      updates.current?.postMessage(null)
    })
  const addProject = (plan: ProjectPlan) => addRecords((existing) => projectRecords(plan, existing))
  async function executeRecommendation(
    finding: Observation,
    action: Operation | { kind: 'reject'; plan: string },
    revision: number,
    now: Date,
    choice: Choice,
    signal: AbortSignal,
  ) {
    let comparison: Comparison | undefined
    await enqueue(async (saved) => {
      if (saved.revision !== revision) throw Error('Workspace changed. Review the finding again.')
      signal.throwIfAborted()
      const items = saved.data.items.filter((row) => !isHiring(row))
      const today = dateKey(now)
      const verified = await verifyRecommendation(
        endpoint,
        finding,
        items,
        today,
        signal,
        action.kind === 'dismiss' ? action.id : undefined,
      )
      // Rebuild the approved operation from the authoritative finding before committing it.
      const plan = recommend(verified.current, today, items)
      const key = await followupId(followupKey(verified.current))
      const category = 'check' in finding ? finding.check : finding.category
      const reference = category + '/' + key.slice(0, 32)
      if (action.kind === 'reject') {
        if (action.plan !== plan.kind) throw Error('The suggestion changed. Review it again.')
        signal.throwIfAborted()
        await rejectSuggestion(revision, reference, plan.kind)
        updates.current?.postMessage(null)
        await refreshAfterSave()
        return
      }
      const checked = operation(plan, choice, items, now, key)
      if (JSON.stringify(checked) !== JSON.stringify(action))
        throw Error('The proposed change is out of date. Review it again.')
      signal.throwIfAborted()
      if (action.kind === 'compare') {
        if (!verified.model || !('check' in finding) || finding.check !== 'Duplicates')
          throw Error('Cannot compare this finding.')
        comparison = compareEntries(
          verified.model,
          finding.entries.map((e) => e.id),
        )
      }
      if (action.kind === 'update') validate({ ...action.row, ...action.patch }, items)
      if (action.kind === 'create') validate(action.row, items)
      await applyOperation(saved, action, reference, verified.version)
      updates.current?.postMessage(null)
      await refreshAfterSave()
    })
    return comparison
  }
  const approveScenario = (
    plan: Scenario,
    day: string,
    edges: Dependency[],
    revision: number,
    estimate: string,
  ) =>
    enqueue(async (saved) => {
      if (saved.revision !== revision) throw Error('Workspace changed. Reopen the simulation.')
      const calibration = await calibrationFor(endpoint)
      if (estimateVersion(calibration) !== estimate)
        throw Error('The delivery estimate changed. Reopen the simulation.')
      const preview = simulate(visibleKnowledge(saved.data.items), edges, plan, day, calibration)
      if (!preview.edits.length) throw Error('Choose at least one change.')
      await applyScenario(revision, plan, day, edges)
      updates.current?.postMessage(null)
      await refreshAfterSave()
    })
  const undoAction = (id: number, revision: number, syncVersion?: number) =>
    enqueue(async (saved) => {
      if (saved.revision !== revision) throw Error('Workspace changed. Review the action again.')
      await undoOperation(id, revision, syncVersion)
      updates.current?.postMessage(null)
      await refreshAfterSave()
    })
  const addTask = (plan: TaskPlan) => addRecords((existing) => taskRecords(plan, existing))
  const addRecords = (prepare: (existing: RecordItem[]) => RecordItem[]) =>
    enqueue(async (saved) => {
      const rows = prepare(saved.data.items)
      if (rows.length === 1) await refreshAfterSave(await persist(saved, rows[0]))
      else {
        await createRecords(saved, rows)
        await refreshAfterSave()
      }
      updates.current?.postMessage(null)
    })
  const loadSamples = (today: string, page: string) =>
    addRecords((items) => {
      if (!example) throw Error('Samples are only available in the example workspace.')
      if (page === 'home') return sampleDelivery(today, items)
      if (page === 'hiring') {
        if (items.some(isHiring)) throw Error('Hiring records already exist.')
        return sampleHiring(today)
      }
      if (page === 'delegation') {
        if (items.some((r) => r.kind === 'delegation')) throw Error('Responsibilities already exist.')
        const rows = sampleDelegations(today, items)
        if (!rows.length) throw Error('No example responsibilities are available.')
        return rows
      }
      if (items.some((r) => r.service)) throw Error('Use an empty example catalog.')
      return sampleOperations(today, items)
    })
  return {
    approveScenario,
    executeRecommendation,
    undoAction,
    loadSamples,
    updates,
    saveNotifications,
    writeImpact,
    addTask,
    addProject,
    snapshot,
    old,
    error,
    busy,
    migrate,
    reload,
    write,
  }
}
