import { storageKey, type Workspace, type RecordItem } from '../../workspace'
import { confirmedSnapshot } from './confirmedSnapshot'
import { resources } from '../resources'
import { exampleData } from './sample'
export type Snapshot = { data: Workspace; revision: number }
export const example = new URLSearchParams(location.search).has('example')
export const endpoint = '/api/v1/workspaces/' + (example ? 'example' : 'personal')

async function request(path = '', method = 'GET', revision?: number, body?: unknown) {
  const headers: Record<string, string> = {}
  if (revision !== undefined) headers['If-Match'] = '"' + revision + '"'
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(endpoint + path, {
    method,
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  const tag = response.headers.get('ETag')
  if (response.status === 204) return { tag, value: undefined }
  if (!response.headers.get('content-type')?.includes('json'))
    throw Error('The Span API is unavailable.')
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
export async function createRecords(snapshot: Snapshot, items: RecordItem[]) {
  await request('/imports', 'POST', snapshot.revision, { items, descriptions: {} })
}
export async function load(): Promise<Snapshot> {
  const saved: Snapshot = (await request()).value
  if (saved.revision === 0 && example) {
    await request('/imports', 'POST', 0, exampleData())
    return (await request()).value
  }
  return saved
}
// The old key is read only for migration. Clear it only after checking the saved copy.
export function legacy(): Workspace | undefined {
  if (example) return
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
