import { createInterface } from 'node:readline'
import { z } from 'zod'
import { deployment, incident } from '../input.ts'

// Local producer contract. Providers send confirmed timestamps, never credentials or raw webhook headers.
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const common = { id, title: z.string().trim().min(1).max(500) }
const input = z.union([
  z.strictObject({ ...common, deployment }),
  z.strictObject({ ...common, incident }),
  z.strictObject({ id, resolvedAt: z.int().positive() }),
  z.strictObject({ id, recoveredAt: z.int().positive() }),
])
export async function ingestEvent(raw, space, port = 5187) {
  if (!['personal', 'example'].includes(space) || ![5187, 5188].includes(port))
    throw Error('Choose a workspace.')
  const event = input.safeParse(raw)
  if (!event.success) throw Error('Check the event ID, title, timestamps and operation details.')
  const value = event.data
  const kind = value.deployment || value.recoveredAt ? 'deployment' : 'incident'
  const base = 'http://127.0.0.1:' + port + '/api/v1/workspaces/' + space + '/' + kind + 's'
  const path = base + '/' + value.id
  const field = kind === 'incident' ? 'resolvedAt' : 'recoveredAt'
  const request = (url, init) => fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(5000) })
  for (let attempt = 0; attempt < 3; attempt++) {
    const collection = await request(base + '?limit=1')
    if (!collection.ok) throw Error('Cannot load the workspace.')
    const revision = collection.headers.get('etag')
    await collection.body.cancel()
    const current = await request(path)
    if (!current.ok && current.status !== 404) throw Error('Cannot read the event.')
    const stored = current.ok ? await current.json() : undefined
    if (!stored) await current.body.cancel()
    let body = value
    if (value[field]) {
      if (!stored) throw Error('Record the original event first.')
      if (stored[kind][field] === value[field]) return 'unchanged'
      if (stored[kind][field] != null) throw Error('A different recovery time is already saved.')
      body = { [kind]: { ...stored[kind], [field]: value[field] } }
    } else if (stored) {
      if (Object.entries(value[kind]).every(([key, v]) => stored[kind][key] === v)) return 'unchanged'
      throw Error('Event ID already used. Review the saved record.')
    }
    const response = await request(stored ? path : base, {
      method: stored ? 'PATCH' : 'POST',
      headers: { 'If-Match': revision, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    if (response.ok) return stored ? 'updated' : 'created'
    if (response.status !== 412) throw Error(result.title || 'The workspace rejected the event.')
  }
  throw Error('Workspace changed during import. Retry the event.')
}
if (import.meta.main) {
  let line = 0
  try {
    for await (const raw of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      line++
      if (!raw.trim()) continue
      const status = await ingestEvent(JSON.parse(raw), process.argv[2])
      console.log(line, status)
    }
  } catch (e) {
    console.error('Line ' + line, e instanceof SyntaxError ? 'Invalid JSON' : e.message)
    process.exitCode = 1
  }
}
