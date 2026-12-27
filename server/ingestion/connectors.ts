import { batchSize, type Query } from './pipeline.ts'
import { check, type Connector, type Change, type Source } from './model.ts'

export function personalRecords(query: Query, table = 'workspace_em.changes'): Connector {
  check(/^workspace_em\.(changes|ingest_test_[a-f0-9]+_changes)$/.test(table), 'source table')
  return {
    source: 'personal',
    stream: 'records',
    mapperVersion: 1,
    async readPage(cursor) {
      const [v, id] = cursor ? cursor.split(':') : ['0', '']
      check(/^\d+$/.test(v) && /^[a-zA-Z0-9_-]{0,100}$/.test(id), 'record cursor')
      // Multiple rows may share a revision. Never checkpoint a revision alone.
      const sql =
        'SELECT revision,id,deleted,payload,toUnixTimestamp64Milli(recorded_at) AS ms FROM ' +
        table +
        " WHERE id!='@meta' AND (revision,id)>(" +
        v +
        ",'" +
        id +
        "') ORDER BY revision,id LIMIT " +
        batchSize +
        ' FORMAT JSONEachRow'
      const rows = (await query(sql))
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
      const last = rows.at(-1)
      return {
        cursor: last ? last.revision + ':' + last.id : cursor,
        done: rows.length < batchSize,
        events: rows.map((r) => ({
          id: r.revision + ':' + r.id,
          version: Number(r.revision),
          at: Number(r.ms),
          payload: { id: r.id, deleted: r.deleted, record: r.payload },
        })),
      }
    },
    map(event) {
      const { id, deleted, record } = event.payload as { id: string; deleted: number; record: string }
      return { type: 'record', id, data: deleted ? null : JSON.parse(record) }
    },
  }
}

// The JSON-lines and verified push adapters share an explicit envelope.
export function mappedSource(source: string, stream: string): Source {
  check(source !== 'personal', 'reserved source')
  return { source, stream, mapperVersion: 1, map: (event) => event.payload as Change }
}
