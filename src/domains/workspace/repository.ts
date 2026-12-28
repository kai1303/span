import { storageKey, type Workspace, type NotificationReads, type RecordItem } from '../../workspace'
import type { Operation } from './recommendationActions'
import { confirmedSnapshot } from './confirmedSnapshot'
import { resources } from '../resources'
import { contributorExample } from './sampleContributor'
import { isContributor, personalEndpoint } from './identity'
import { exampleData } from './sample'
export type Snapshot = { data: Workspace; revision: number }
export const example = new URLSearchParams(location.search).has('example')
export const endpoint = example
  ? '/api/v1/workspaces/' + (isContributor ? 'ic-example' : 'example')
  : personalEndpoint

async function request(
  path = '',
  method = 'GET',
  revision?: number,
  body?: unknown,
  syncVersion?: number,
  actionKey?: string,
) {
  const headers: Record<string, string> = {}
  if (revision !== undefined) headers['If-Match'] = '"' + revision + '"'
  if (syncVersion !== undefined) headers['X-Sync-Version'] = String(syncVersion)
  if (actionKey) headers['X-Span-Action'] = actionKey
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(endpoint + path, {
    method,
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  const tag = response.headers.get('ETag')
  if (response.status === 204) return { tag, value: undefined }
  if (!response.headers.get('content-type')?.includes('json')) throw Error('The Span API is unavailable.')
  const result = await response.json()
  if (!response.ok) throw Error(result.title || 'Unable to save changes.')
  return { tag, value: result }
}
export async function persist(snapshot: Snapshot, item: RecordItem, remove = false) {
  const existing = snapshot.data.items.some((i) => i.id === item.id)
  const path = '/' + resources[item.kind] + (existing ? '/' + item.id : '')
  const { tag, value } = await request(
    path,
    remove ? 'DELETE' : existing ? 'PUT' : 'POST',
    snapshot.revision,
    remove ? undefined : item,
  )
  if (!remove) return confirmedSnapshot(snapshot, item, value, tag)
}
export async function applyOperation(snapshot: Snapshot, action: Operation, key: string, version?: number) {
  const rev = snapshot.revision
  if (action.kind === 'compare') return request('/action-comparisons', 'POST', rev, { key })
  if (action.kind === 'dismiss') {
    if (example || version === undefined || !action.id || ['.', '..'].includes(action.id))
      throw Error('Cannot verify the claim.')
    return request(
      '/ai-sync/knowledge/claims/' + encodeURIComponent(action.id),
      'PATCH',
      rev,
      { approve: false },
      version,
      key,
    )
  }
  const { row } = action
  const path = '/' + resources[row.kind]
  if (action.kind === 'create') {
    if (snapshot.data.items.some((r) => r.id === row.id)) throw Error('This action has already been applied.')
    return request(path, 'POST', rev, row, undefined, key)
  }
  return request(path + '/' + encodeURIComponent(row.id), 'PATCH', rev, action.patch, undefined, key)
}

export async function applyScenario(
  revision: number,
  plan: import('../delivery/simulation').Scenario,
  day: string,
  evidence: import('../delivery/simulation').Dependency[],
) {
  return request('/delivery-scenarios', 'POST', revision, { ...plan, day, evidence })
}

export function rejectSuggestion(revision: number, key: string, kind: string) {
  return request('/recommendation-rejections', 'POST', revision, { key, kind })
}
export async function undoOperation(id: number, revision: number, syncVersion?: number) {
  return request(
    syncVersion === undefined ? '/action-reversals' : '/ai-sync/knowledge/restorations',
    'POST',
    revision,
    { id },
    syncVersion,
  )
}

export async function saveNotificationReads(snapshot: Snapshot, reads: NotificationReads): Promise<Snapshot> {
  const { tag, value } = await request('/notification-reads', 'PATCH', snapshot.revision, reads)
  const revision = snapshot.revision + 1
  if (tag !== '"' + revision + '"') return load()
  return { revision, data: { ...snapshot.data, notificationReads: value } }
}

export async function createRecords(snapshot: Snapshot, items: RecordItem[]) {
  await request('/imports', 'POST', snapshot.revision, { items, descriptions: {} })
}
export async function load(): Promise<Snapshot> {
  const saved: Snapshot = (await request()).value
  if (saved.revision === 0 && example) {
    await request('/imports', 'POST', 0, isContributor ? contributorExample() : exampleData())
    return (await request()).value
  }
  return saved
}
// The old key is read only for migration. Clear it only after checking the saved copy.
export function legacy(): Workspace | undefined {
  if (example || isContributor) return
  const raw = localStorage.getItem(storageKey)
  if (!raw) return
  const old = JSON.parse(raw)
  if (!Array.isArray(old?.items) || !old.descriptions)
    throw Error('Unrecognized browser records. The original data was left in place.')
  if (old.items.length || Object.values(old.descriptions).some(Boolean)) return old
}
export async function importRecords(saved: Snapshot, old: Workspace) {
  if (old.items.some((r) => saved.data.items.some((i) => i.id === r.id)))
    throw Error('Some IDs already exist. Import stopped to protect both copies.')
  await request('/imports', 'POST', saved.revision, old)
  const check = await load()
  if (
    check.revision === saved.revision + 1 &&
    old.items.every((r) =>
      check.data.items.some(
        (i) =>
          i.id === r.id &&
          Object.entries(r).every(([k, v]) => JSON.stringify(i[k as keyof typeof i]) === JSON.stringify(v)),
      ),
    ) &&
    Object.entries(old.descriptions).every(([k, v]) => check.data.descriptions[k] === v) &&
    JSON.stringify(legacy()) === JSON.stringify(old)
  )
    localStorage.removeItem(storageKey)
  return check
}

export type Change = { revision: number; at: number; fields: string[]; created: boolean }
export async function activity(item: RecordItem): Promise<Change[]> {
  return (await request('/' + resources[item.kind] + '/' + item.id + '/activity')).value
}

export type BackgroundCheck = { checkedAt: number; incomplete: boolean; impacts?: number; forecasts?: number }

export async function backgroundCheck(): Promise<BackgroundCheck | undefined> {
  if (example) return
  const { value } = await request('/action-outcomes')
  if (Number.isSafeInteger(value?.checkedAt) && value.checkedAt > 0) return value
}

// A per-browser view preference, isolated by role and example mode.
const visitKey = 'span.home.last-view.v1:' + endpoint
export function lastHomeVisit(): import('./home/visitChanges').Visit | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(visitKey) ?? 'null')
    if (value?.rows && Number.isSafeInteger(value.at)) return value
  } catch {
    /* Storage may be disabled. */
  }
}
export function rememberHome(visit: import('./home/visitChanges').Visit) {
  try {
    if ((lastHomeVisit()?.at ?? 0) <= visit.at) localStorage.setItem(visitKey, JSON.stringify(visit))
    return true
  } catch {
    return false
  }
}
