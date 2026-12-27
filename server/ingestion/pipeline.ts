import { check, key, normalize, validateRaw, type RawEvent, type Source, type Connector } from './model.ts'

export type Query = (sql: string, body?: string) => Promise<string>
export const batchSize = 40
type Stored = { event_id: string; version: string; occurred_ms: string; payload: string }
type Operation = 'sync' | 'replay' | 'push'
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const busy = new Set<string>()
const lines = (result: string) =>
  result
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((s) => JSON.parse(s))
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => {
    if (typeof v === 'number') check(Number.isFinite(v), 'JSON number')
    check(!['undefined', 'function', 'symbol', 'bigint'].includes(typeof v), 'JSON value')
    if (v && typeof v === 'object' && !Array.isArray(v))
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, v[k]]),
      )
    return v
  })
}
function decode(row: Stored): RawEvent {
  return {
    id: row.event_id,
    version: Number(row.version),
    at: Number(row.occurred_ms),
    payload: JSON.parse(row.payload),
  }
}

export function pipeline(query: Query, prefix = 'workspace_em.ingest_') {
  check(/^workspace_em\.ingest_(?:test_[a-f0-9]+_)?$/.test(prefix), 'table prefix')
  const select = async (sql: string) => lines(await query(sql + ' FORMAT JSONEachRow'))
  async function insert(table: string, rows: object[]) {
    if (rows.length)
      await query(
        'INSERT INTO ' + prefix + table + ' FORMAT JSONEachRow',
        rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
      )
  }
  async function run(conn: Source, operation: Operation, pushed?: RawEvent[]) {
    const { source, stream, mapperVersion } = conn
    key(source)
    key(stream)
    check(
      Number.isSafeInteger(mapperVersion) && mapperVersion > 0 && mapperVersion <= 4294967295,
      'mapper version',
    )
    const lock = JSON.stringify([prefix, source, stream])
    if (busy.has(lock)) throw Error('Source already running')
    const scope = { source, stream }
    const where = "source='" + source + "' AND stream='" + stream + "'"
    const run_id = crypto.randomUUID()
    let cursor = '',
      event_count = 0,
      retries = 0,
      step = 0,
      phase = 'start'
    async function log(state: string, error_stage = '') {
      await insert('runs', [
        { ...scope, operation, run_id, step: ++step, state, cursor, event_count, retries, error_stage },
      ])
    }
    async function retry<T>(fn: () => Promise<T>) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await fn()
        } catch (err) {
          const message = (err as Error).message
          const transient =
            (err as { retryable?: boolean }).retryable ||
            /^(fetch failed|ClickHouse error (429|5\d\d)|The operation was aborted due to timeout)/.test(
              message,
            )
          if (!transient || attempt >= 3) throw err
          retries++
          await wait(150 * 2 ** attempt + Math.random() * 75)
        }
      }
    }
    async function ingest(events: RawEvent[]) {
      phase = 'validate'
      check(events.length <= batchSize, 'batch size')
      if (!events.length) return
      const batch = new Map<string, RawEvent>()
      for (const event of events) {
        validateRaw(event)
        const prior = batch.get(event.id)
        if (prior && canonical(prior) !== canonical(event)) throw Error('Event ID collision')
        batch.set(event.id, event)
      }
      const unique = [...batch.values()]
      const ids = unique.map((e) => "'" + e.id + "'").join(',')
      const filter = where + ' AND event_id IN (' + ids + ')'
      if (operation !== 'replay') {
        phase = 'raw'
        const existing = await retry(() =>
          select('SELECT event_id,version,occurred_ms,payload FROM ' + prefix + 'raw FINAL WHERE ' + filter),
        )
        for (const row of existing) {
          const old = decode(row)
          if (canonical(old) !== canonical(batch.get(old.id))) throw Error('Event ID collision')
          batch.delete(old.id)
        }
        const rows = [...batch.values()].map((e) => ({
          ...scope,
          event_id: e.id,
          version: e.version,
          occurred_ms: e.at,
          payload: canonical(e.payload),
        }))
        await retry(() => insert('raw', rows))
      }
      phase = 'map'
      const mapped = unique.map((e) => {
        const change = conn.map(structuredClone(e))
        return {
          ...scope,
          event_id: e.id,
          version: e.version,
          occurred_ms: e.at,
          mapper_version: mapperVersion,
          ...normalize(e, change),
        }
      })
      phase = 'history'
      const written = await retry(() =>
        select(
          'SELECT event_id,entity_type,entity_id,mapper_version FROM ' +
            prefix +
            'history FINAL WHERE ' +
            filter,
        ),
      )
      const fresh = mapped.filter((row) => {
        const prior = written.filter((w) => w.event_id === row.event_id)
        check(
          prior.every((w) => w.entity_id === row.entity_id && w.entity_type === row.entity_type),
          'changed event identity',
        )
        return !prior.some((w) => w.mapper_version === mapperVersion)
      })
      await retry(() => insert('history', fresh))
      event_count += fresh.length
    }
    busy.add(lock)
    try {
      if (operation === 'sync') {
        const latest = await retry(() =>
          select(
            'SELECT cursor FROM ' +
              prefix +
              'runs WHERE ' +
              where +
              " AND operation='sync' AND state='checkpoint' ORDER BY recorded_at DESC,step DESC LIMIT 1",
          ),
        )
        cursor = latest[0]?.cursor ?? ''
      }
      await log('running')
      if (operation === 'push') {
        await ingest(pushed!)
      } else if (operation === 'replay') {
        while (true) {
          phase = 'replay'
          const rows = await retry(() =>
            select(
              'SELECT event_id,version,occurred_ms,payload FROM ' +
                prefix +
                'raw FINAL WHERE ' +
                where +
                " AND event_id>'" +
                cursor +
                "' ORDER BY event_id LIMIT " +
                batchSize,
            ),
          )
          if (!rows.length) break
          await ingest(rows.map(decode))
          cursor = rows.at(-1).event_id
        }
      } else {
        const visited = new Set<string>([cursor])
        while (true) {
          phase = 'read'
          const page = await retry(() => (conn as Connector).readPage(cursor, AbortSignal.timeout(20000)))
          check(
            Array.isArray(page.events) &&
              typeof page.done === 'boolean' &&
              typeof page.cursor === 'string' &&
              page.cursor.length <= 4096,
            'connector response',
          )
          if (page.done && !page.events.length && page.cursor === cursor) break
          check(page.cursor.length > 0 && !visited.has(page.cursor), 'non-advancing cursor')
          visited.add(page.cursor)
          await ingest(page.events)
          phase = 'checkpoint'
          cursor = page.cursor
          await log('checkpoint')
          if (page.done) break
        }
      }
      phase = 'finish'
      await log('ok')
      return { source, stream, operation, written: event_count, retries, run_id }
    } catch (err) {
      await log('failed', phase).catch(() => {})
      throw err
    } finally {
      busy.delete(lock)
    }
  }
  return {
    sync: (conn: Connector) => run(conn, 'sync'),
    replay: (conn: Source) => run(conn, 'replay'),
    push: (conn: Source, events: RawEvent[]) => run(conn, 'push', events),
    summary: () =>
      select(
        'SELECT entity_type, kind, count() AS total FROM ' +
          prefix +
          'current GROUP BY entity_type,kind ORDER BY entity_type,kind',
      ),
    status: () =>
      select(
        'SELECT source,stream,operation,state,event_count,retries,error_stage,recorded_at FROM ' +
          prefix +
          'runs ORDER BY recorded_at DESC,step DESC LIMIT 1 BY source,stream,operation',
      ),
  }
}
